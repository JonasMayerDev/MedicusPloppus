import base64
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from backend.consultations import ConsultationError, ConsultationStore
from backend.diagnostics import ACTIONS, NO_FINDINGS, consent_tool, diagnostic_context, image_files
from backend.voice.patient import persona as find_persona
from backend.voice.providers.gpt_live import GPTLiveProvider
from backend.voice.providers.openai import OpenAIProvider

# A single transparent pixel, only for transport tests, never a patient finding.
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=")


class DiagnosticFixture:
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.assets = Path(self.directory.name) / "assets"
        self.environment = patch.dict(os.environ, {"PATIENT_ASSETS_DIR": str(self.assets)})
        self.environment.start()
        self.addCleanup(self.environment.stop)
        self.store = ConsultationStore(Path(self.directory.name) / "consultations")
        self.consultation = self.store.create("Examinations", "", find_persona("mia-wagner"))
        self.id = self.consultation["id"]

    def image(self, action="left_hand", name="01 front.png", persona="mia-wagner"):
        category = "body" if ACTIONS[action]["kind"] == "body" else "diagnostics"
        path = self.assets / persona / category / action / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(PNG)
        return path

    def consent(self, action="left_hand", granted=True, request="consent1"):
        return self.store.diagnostic_action(self.id, action, request, granted=granted)

    def perform(self, action="left_hand", request="perform1"):
        return self.store.diagnostic_action(self.id, action, request)


class DiagnosticTests(DiagnosticFixture, unittest.TestCase):
    def test_body_attempt_without_consent_records_steering_and_never_exposes_images(self):
        self.image()
        result = self.perform()
        self.assertEqual(result["event"]["status"], "denied")
        self.assertEqual(result["event"]["images"], [])
        self.assertIn("without asking", result["event"]["steering"])
        self.assertIn("left hand", result["event"]["steering"])
        saved = self.store.get(self.id)
        self.assertFalse(saved["diagnostic_permissions"].get("left_hand", False))
        self.assertIn(result["event"]["message"], diagnostic_context(saved))

    def test_referral_cannot_be_performed_before_permission_even_if_images_exist(self):
        self.image("xray")
        with self.assertRaisesRegex(ConsultationError, "permission"):
            self.perform("xray")
        self.assertEqual(self.store.get(self.id)["diagnostic_events"], [])

    def test_consent_is_specific_to_one_action_and_can_be_withdrawn(self):
        self.consent()
        self.assertEqual(self.perform("right_hand")["event"]["status"], "denied")
        with self.assertRaises(ConsultationError):
            self.perform("xray")
        self.consent(granted=False, request="withdraw")
        self.assertEqual(self.perform(request="after-withdraw")["event"]["status"], "denied")

    def test_permitted_action_returns_all_sorted_images_and_logs_once(self):
        self.image(name="02 side.jpg")
        self.image(name="01 front.png")
        self.image(name="notes.txt")
        self.consent()
        with self.assertLogs("backend.consultations", level="INFO") as logs:
            result = self.perform()
            duplicate = self.perform()
        self.assertEqual(result, duplicate)
        self.assertEqual(len(logs.output), 1)
        self.assertEqual(result["event"]["status"], "completed")
        self.assertEqual([image["name"] for image in result["event"]["images"]], ["01 front.png", "02 side.jpg"])
        self.assertIn("01%20front.png", result["event"]["images"][0]["url"])

    def test_lab_report_completes_a_blood_count_and_invalid_reports_are_ignored(self):
        path = self.assets / "mia-wagner" / "diagnostics" / "blood_count_full" / "report.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text('{"title": "FBC", "sections": [{"name": "Blood count", "rows": '
                        '[{"test": "Leukocytes", "value": "10.9", "flag": "H"}]}]}', encoding="utf-8")
        self.consent("blood_count_full", request="grant-fbc")
        result = self.perform("blood_count_full", request="perform-fbc")
        self.assertEqual(result["event"]["status"], "completed")
        self.assertEqual(result["event"]["report"]["sections"][0]["rows"][0]["value"], "10.9")
        path.write_text('{"sections": "broken"}', encoding="utf-8")
        self.consent("blood_count_small", request="grant-sbc")
        self.assertEqual(self.perform("blood_count_small", request="perform-sbc")["event"]["status"], "normal")

    def test_zero_images_returns_normal_findings_for_body_and_referral(self):
        for action in ("left_hand", "ultrasound"):
            self.consent(action, request=f"grant-{action}")
            result = self.perform(action, request=f"perform-{action}")
            self.assertEqual(result["event"]["status"], "normal")
            self.assertEqual(result["event"]["message"], NO_FINDINGS)
            self.assertEqual(result["event"]["message"], "No abnormal findings")
            self.assertEqual(result["event"]["images"], [])

    def test_image_lookup_is_patient_specific_and_rejects_traversal_and_unsupported_files(self):
        self.image(persona="another_patient")
        self.image(name="document.svg")
        self.assertEqual(image_files("mia-wagner", "left_hand"), [])
        self.assertEqual(image_files("../another_patient", "left_hand"), [])
        self.assertEqual(image_files("mia-wagner", "../left_hand"), [])

    def test_images_cannot_escape_the_action_directory_through_symlinks(self):
        outside = Path(self.directory.name) / "private.png"
        outside.write_bytes(PNG)
        folder = self.assets / "mia-wagner" / "body" / "left_hand"
        folder.mkdir(parents=True)
        (folder / "leak.png").symlink_to(outside)
        self.assertEqual(image_files("mia-wagner", "left_hand"), [])

    def test_permission_and_findings_survive_reopening_and_old_requests_do_not_reapply(self):
        self.image()
        self.consent()
        event = self.perform()["event"]
        self.consent(granted=False, request="withdraw")
        repeated = self.consent()
        self.assertFalse(repeated["permissions"]["left_hand"])
        saved = ConsultationStore(self.store.directory).get(self.id)
        self.assertIn(event, saved["diagnostic_events"])
        self.assertEqual(len(saved["diagnostic_events"]), 3)

    def test_request_id_cannot_change_action_or_granted_value(self):
        self.consent()
        with self.assertRaises(ConsultationError):
            self.consent("right_hand")
        with self.assertRaises(ConsultationError):
            self.consent(granted=False)

    def test_finished_consultations_reject_new_permissions_and_examinations(self):
        self.store.finish(self.id)
        with self.assertRaises(ConsultationError):
            self.consent()
        with self.assertRaises(ConsultationError):
            self.perform()

    def test_invalid_actions_and_non_boolean_permissions_are_rejected(self):
        for action in ("unknown", "../../private"):
            with self.assertRaises(ConsultationError):
                self.consent(action)
        with self.assertRaises(ConsultationError):
            self.consent(granted="yes")

    def test_provider_tools_and_live_command_permissions_are_configured(self):
        live = GPTLiveProvider().configuration()
        tool = live["delegation"]["responses"]["tools"][0]
        self.assertEqual(tool, consent_tool())
        self.assertEqual(tool["parameters"]["properties"]["action_id"]["enum"], list(ACTIONS))
        for command in ("session.instructions.append", "response.item.create", "response.create"):
            self.assertIn(command, live["client"]["data_channel"]["allowed_client_events"])
        self.assertIn("Delegate requests for permission", live["instructions"])
        self.assertEqual(OpenAIProvider().configuration()["tools"][0]["name"], "set_diagnostic_permission")


@unittest.skipUnless(importlib.util.find_spec("fastapi") and importlib.util.find_spec("httpx"), "FastAPI not installed")
class DiagnosticApiTests(DiagnosticFixture, unittest.TestCase):
    def test_http_consent_execution_image_history_and_closed_session(self):
        from fastapi.testclient import TestClient
        import backend.main as main
        with patch.object(main, "consultations", self.store):
            client = TestClient(main.app)
            voice = client.post("/api/voice/sessions", json={"consultation_id": self.id}).json()
            session_id = voice["session_id"]
            denied = client.post(f"/api/consultations/{self.id}/diagnostics/perform",
                                 json={"action_id": "left_hand", "request_id": "attempt"}).json()
            self.assertEqual(denied["event"]["status"], "denied")
            self.image("xray")
            permission = client.post(f"/api/voice/sessions/{session_id}/diagnostics/permission",
                                     json={"action_id": "xray", "call_id": "call1", "granted": True})
            self.assertTrue(permission.json()["permissions"]["xray"])
            performed = client.post(f"/api/consultations/{self.id}/diagnostics/perform",
                                   json={"action_id": "xray", "request_id": "perform"}).json()
            url = performed["event"]["images"][0]["url"]
            image = client.get(url)
            self.assertEqual(image.content, PNG)
            self.assertEqual(image.headers["content-type"], "image/png")
            resumed = client.post("/api/voice/sessions", json={"consultation_id": self.id}).json()
            self.assertIn("without asking", resumed["emotion_decision"]["patient_text"])
            self.assertTrue(resumed["emotion_decision"]["simulation_context"])
            client.post(f"/api/voice/sessions/{session_id}/events", json={"events": [], "close": True})
            self.assertEqual(client.post(f"/api/voice/sessions/{session_id}/diagnostics/permission",
                             json={"action_id": "xray", "call_id": "late", "granted": False}).status_code, 409)
            client.post(f"/api/consultations/{self.id}/finish")
            self.assertEqual(client.get(url).status_code, 200)


if __name__ == "__main__":
    unittest.main()

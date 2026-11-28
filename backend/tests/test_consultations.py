import importlib.util
import os
import tempfile
import unittest
from unittest.mock import patch

from backend.consultations import (DIAGNOSIS_PENDING, EVALUATION, IN_CONVERSATION, ConsultationError,
                                   ConsultationStore, summary)
from backend.voice.patient import PATIENT_PROMPT, PERSONAS, resume_prompt


def entry(id, role="user", text="Hello", final=True):
    return {"type": "transcript", "item_id": id, "role": role, "text": text,
            "final": final, "interrupted": False, "sequence": 1}


class ConsultationStoreTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.store = ConsultationStore(self.directory.name)
        self.consultation = self.store.create("Cough", "Dr. Test", PERSONAS["alex_morgan"])

    def tearDown(self):
        self.directory.cleanup()

    def test_lifecycle_moves_through_all_states(self):
        id = self.consultation["id"]
        self.assertEqual(self.consultation["status"], IN_CONVERSATION)
        self.store.update(id, elapsed_seconds=90)
        self.assertEqual(self.store.finish(id)["status"], DIAGNOSIS_PENDING)
        draft = self.store.update(id, diagnosis="Viral bronchitis")
        self.assertEqual(draft["diagnosis"], "Viral bronchitis")
        done = self.store.submit(id, "Viral bronchitis", "Rest, fluids")
        self.assertEqual(done["status"], EVALUATION)
        self.assertIsNotNone(done["submitted_at"])
        self.assertEqual(ConsultationStore(self.directory.name).get(id)["next_steps"], "Rest, fluids")

    def test_state_rules_are_enforced(self):
        id = self.consultation["id"]
        with self.assertRaises(ConsultationError):
            self.store.update(id, diagnosis="too early")
        with self.assertRaises(ConsultationError):
            self.store.submit(id, "too early", "")
        self.store.finish(id)
        with self.assertRaises(ConsultationError):
            self.store.finish(id)
        with self.assertRaises(ConsultationError):
            self.store.update(id, elapsed_seconds=10)
        with self.assertRaisesRegex(ConsultationError, "diagnosis"):
            self.store.submit(id, "   ", "")
        self.store.submit(id, "Bronchitis", "")
        with self.assertRaises(ConsultationError):
            self.store.update(id, diagnosis="changed later")

    def test_transcripts_of_several_voice_connections_are_merged_in_order(self):
        id = self.consultation["id"]
        self.store.merge_transcript(id, "v1", [entry("live-user-1"), entry("live-assistant-1", "assistant", "Hi")])
        self.store.merge_transcript(id, "v1", [entry("live-user-1", text="Hello Alex")])
        # A resumed connection restarts its local item numbering; keys stay unique.
        self.store.merge_transcript(id, "v2", [entry("live-user-1", text="Where were we?")])
        texts = [t["text"] for t in self.store.get(id)["transcript"]]
        self.assertEqual(texts, ["Hello Alex", "Hi", "Where were we?"])
        self.store.finish(id)
        self.store.merge_transcript(id, "v3", [entry("late")])
        self.assertEqual(len(self.store.get(id)["transcript"]), 3)

    def test_listing_is_newest_first_and_summary_has_no_transcript(self):
        second = self.store.create("Second", "", PERSONAS["alex_morgan"])
        self.assertEqual([c["id"] for c in self.store.list()][0], second["id"])
        self.assertNotIn("transcript", summary(second))

    def test_unknown_or_malformed_ids_raise_key_error(self):
        for id in ["0" * 32, "../../etc/passwd", "abc"]:
            with self.assertRaises(KeyError):
                self.store.get(id)


class ResumePromptTests(unittest.TestCase):
    def test_resume_prompt_contains_previous_conversation(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(resume_prompt("alex_morgan", []), PATIENT_PROMPT)
            prompt = resume_prompt("alex_morgan", [
                {"role": "user", "text": "How long have you had the cough?"},
                {"role": "assistant", "text": "About three days."},
                {"role": "user", "text": "  "},
            ])
        self.assertIn("Doctor: How long have you had the cough?", prompt)
        self.assertIn("You: About three days.", prompt)
        self.assertIn("resuming", prompt)

    def test_unknown_persona(self):
        with self.assertRaises(KeyError):
            resume_prompt("nobody", [])


@unittest.skipUnless(importlib.util.find_spec("fastapi") and importlib.util.find_spec("httpx"), "FastAPI not installed")
class ApiTests(unittest.TestCase):
    def setUp(self):
        from fastapi.testclient import TestClient
        import backend.main as main
        self.directory = tempfile.TemporaryDirectory()
        self.original = main.consultations
        main.consultations = ConsultationStore(self.directory.name)
        self.main = main
        self.client = TestClient(main.app)

    def tearDown(self):
        self.main.consultations = self.original
        self.directory.cleanup()

    def test_full_flow_over_http(self):
        c = self.client
        self.assertEqual(c.get("/api/personas").json()[0]["name"], "Alex Morgan")
        created = c.post("/api/consultations", json={"persona_id": "alex_morgan", "doctor": "Dr. A"}).json()
        self.assertEqual(created["title"], "Consultation with Alex Morgan")
        voice = c.post("/api/voice/sessions", json={"consultation_id": created["id"]}).json()
        c.post(f"/api/voice/sessions/{voice['session_id']}/events", json={"events": [entry("u1")]})
        self.assertEqual(c.get(f"/api/consultations/{created['id']}").json()["transcript"][0]["text"], "Hello")
        resumed = c.post("/api/voice/sessions", json={"consultation_id": created["id"]}).json()
        self.assertIn("Doctor: Hello", resumed["connection"]["session"]["instructions"])
        self.assertEqual(c.post(f"/api/consultations/{created['id']}/finish").status_code, 200)
        self.assertEqual(c.post("/api/voice/sessions", json={"consultation_id": created["id"]}).status_code, 409)
        self.assertEqual(c.post(f"/api/consultations/{created['id']}/submit", json={"diagnosis": ""}).status_code, 409)
        done = c.post(f"/api/consultations/{created['id']}/submit", json={"diagnosis": "Bronchitis", "next_steps": "Rest"})
        self.assertEqual(done.json()["status"], EVALUATION)
        listed = c.get("/api/consultations").json()
        self.assertEqual([x["status"] for x in listed], [EVALUATION])
        self.assertEqual(c.get("/api/consultations/" + "f" * 32).status_code, 404)
        self.assertEqual(c.post("/api/consultations", json={"persona_id": "nobody"}).status_code, 422)


if __name__ == "__main__":
    unittest.main()

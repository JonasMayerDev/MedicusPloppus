import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from backend.patient_images import appearance_image, patient_appearance, patient_images
from backend.voice.emotion import EMOTIONS


class PatientImageTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        environment = patch.dict(os.environ, {"PATIENT_ASSETS_DIR": str(self.root)})
        environment.start()
        self.addCleanup(environment.stop)

    def image(self, *parts, name="patient.png"):
        path = self.root / "alex_morgan" / "appearance" / Path(*parts) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"image transport fixture")
        return path

    def test_missing_images_are_explicit_and_all_emotions_are_supported(self):
        self.assertEqual(patient_appearance("alex_morgan"), {
            "body": None, "face": None, "emotions": dict.fromkeys(EMOTIONS),
        })

    def test_full_body_and_default_face_have_separate_public_image_urls(self):
        body = self.image("body")
        face = self.image("face", "default")
        appearance = patient_appearance("alex_morgan")
        self.assertEqual(appearance_image("alex_morgan", "body"), body)
        self.assertEqual(appearance_image("alex_morgan", "face"), face)
        self.assertIn("/appearance/body?v=", appearance["body"])
        self.assertIn("/appearance/face?v=", appearance["face"])

    def test_each_emotion_is_independent_and_missing_variants_preserve_default(self):
        default = self.image("face", "default")
        happy = self.image("face", "happy")
        appearance = patient_appearance("alex_morgan")
        self.assertIn("/appearance/happy?v=", appearance["emotions"]["happy"])
        self.assertIsNone(appearance["emotions"]["sad"])
        self.assertEqual(appearance_image("alex_morgan", "happy"), happy)
        self.assertEqual(appearance_image("alex_morgan", "face"), default)

    def test_diagnostic_findings_are_not_public_portrait_variants(self):
        private = self.root / "alex_morgan" / "diagnostics" / "xray" / "finding.png"
        private.parent.mkdir(parents=True)
        private.write_bytes(b"private finding")
        for view in ("xray", "diagnostics", "../diagnostics/xray"):
            self.assertIsNone(appearance_image("alex_morgan", view))
        self.assertEqual(patient_appearance("alex_morgan")["body"], None)

    def test_portraits_do_not_cross_patient_boundaries_or_follow_symlink_directories(self):
        image = self.image("body")
        self.assertIsNone(appearance_image("another_patient", "body"))
        self.assertEqual(patient_images("../alex_morgan", "appearance", "body"), [])
        self.assertEqual(patient_images("alex_morgan", "..", "appearance"), [])
        (self.root / "another_patient").symlink_to(image.parents[2], target_is_directory=True)
        self.assertIsNone(appearance_image("another_patient", "body"))

    def test_only_images_are_selected_and_extra_files_have_a_deterministic_order(self):
        self.image("body", name=".gitkeep")
        self.image("body", name="notes.svg")
        self.image("body", name="02.webp")
        first = self.image("body", name="01.png")
        self.assertEqual(appearance_image("alex_morgan", "body"), first)

    def test_replacing_an_image_changes_its_versioned_url(self):
        image = self.image("body")
        original = patient_appearance("alex_morgan")["body"]
        stat = image.stat()
        os.utime(image, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000))
        self.assertNotEqual(patient_appearance("alex_morgan")["body"], original)

    @unittest.skipUnless(importlib.util.find_spec("fastapi") and importlib.util.find_spec("httpx"), "FastAPI not installed")
    def test_http_portrait_serving_and_metadata(self):
        from fastapi.testclient import TestClient
        from backend.main import app
        self.image("face", "default")
        client = TestClient(app)
        persona = next(persona for persona in client.get("/api/personas").json() if persona["id"] == "alex_morgan")
        response = client.get(persona["appearance"]["face"])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b"image transport fixture")
        self.assertEqual(response.headers["content-type"], "image/png")
        self.assertEqual(client.get("/api/personas/alex_morgan/appearance/xray").status_code, 404)
        self.assertEqual(client.get("/api/personas/unknown/appearance/face").status_code, 404)


if __name__ == "__main__":
    unittest.main()

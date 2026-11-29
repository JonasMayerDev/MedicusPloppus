import hashlib
import importlib.util
import itertools
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from backend.patient_images import appearance_morph, patient_appearance, speech_image, speech_morph
from scripts.precompute_face_morph import ANNOTATIONS, SPEECH_MOUTHS, area, landmarks, speech_landmarks, triangulate


class MorphMeshTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.meshes = {name: landmarks(data)[1] for name, data in ANNOTATIONS.items()}
        cls.names = landmarks(ANNOTATIONS["default"])[0]
        cls.average = [[sum(p[i][axis] for p in cls.meshes.values()) / len(cls.meshes)
                        for axis in (0, 1)] for i in range(len(cls.names))]
        cls.triangles = triangulate(cls.average)

    def test_shared_mesh_covers_the_whole_image_without_holes_or_overlaps(self):
        for name, points in self.meshes.items():
            self.assertEqual(landmarks(ANNOTATIONS[name])[0], self.names)
            total = sum(area(*(points[i] for i in t)) / 2 for t in self.triangles)
            self.assertAlmostEqual(total, 1312 * 1199, places=2)
            self.assertTrue(all(area(*(points[i] for i in t)) > 0 for t in self.triangles))

    def test_no_triangle_folds_at_any_point_between_any_two_emotions(self):
        # The signed area of a linearly interpolated triangle is quadratic in t.
        # Check its endpoints and its minimum, rather than sampling a few frames.
        for (a_name, a), (b_name, b) in itertools.combinations(self.meshes.items(), 2):
            for triangle in self.triangles:
                def signed(t):
                    return area(*[[a[i][axis] + (b[i][axis] - a[i][axis]) * t
                                   for axis in (0, 1)] for i in triangle])
                c = signed(0)
                end = signed(1)
                midpoint = signed(.5)
                q = 2 * (end + c - 2 * midpoint)
                linear = end - c - q
                candidates = [c, end]
                if q > 0 and 0 < -linear / (2 * q) < 1:
                    candidates.append(signed(-linear / (2 * q)))
                self.assertGreater(min(candidates), 0, (a_name, b_name, triangle))

    def test_committed_sidecars_match_the_precomputed_mesh(self):
        root = Path(__file__).resolve().parents[1] / "patient_assets/mia-wagner/appearance/face"
        for name, points in self.meshes.items():
            metadata = json.loads((root / name / "face.png.morph.json").read_text())
            self.assertEqual(metadata["names"], self.names)
            self.assertEqual(metadata["triangles"], self.triangles)
            expected = [[round(x / 1312, 7), round(y / 1199, 7)] for x, y in points]
            self.assertEqual(metadata["points"], expected)

    def test_speech_mesh_matches_emotion_topology_without_foldovers(self):
        root = Path(__file__).resolve().parents[1] / "patient_assets/mia-wagner/appearance/face"
        closed = json.loads((root / "nervous/face.png.morph.json").read_text())
        opened = json.loads((root / "nervous/mouth/open.png.morph.json").read_text())
        self.assertEqual(closed["names"], opened["names"])
        self.assertEqual(closed["triangles"], opened["triangles"])
        self.assertEqual(opened["speechScope"], "face")
        self.assertEqual(opened["mask"], closed["mask"])
        self.assertNotIn("speechRegion", opened)
        jaw = {"chin", "face-boundary-9", "face-boundary-10", "face-boundary-11", "face-boundary-12", "face-boundary-13"}
        for name, a, b in zip(closed["names"], closed["points"], opened["points"]):
            if name in jaw:
                self.assertNotEqual(a, b, name)
            elif not name.startswith("mouth-") and name != "philtrum":
                self.assertEqual(a, b, name)
        for step in range(101):
            t = step / 100
            points = [[x + (y - x) * t for x, y in zip(a, b)]
                      for a, b in zip(closed["points"], opened["points"])]
            self.assertTrue(all(area(*(points[i] for i in tri)) > 0 for tri in opened["triangles"]))

    def test_every_living_emotion_and_default_has_matching_speech_features(self):
        root = Path(__file__).resolve().parents[1] / "patient_assets/mia-wagner/appearance/face"
        self.assertEqual(set(SPEECH_MOUTHS), set(ANNOTATIONS))
        for name in SPEECH_MOUTHS:
            sidecar = root / name / "mouth/open.png.morph.json"
            opened = json.loads(sidecar.read_text())
            expected_names, points = speech_landmarks(name)
            self.assertEqual(opened["names"], expected_names)
            self.assertEqual(opened["triangles"], self.triangles)
            self.assertEqual(opened["points"], [[round(x / 1312, 7), round(y / 1199, 7)] for x, y in points])
            self.assertEqual(opened["speechScope"], "face")
            image = sidecar.with_name("open.png")
            if image.exists():
                self.assertEqual(hashlib.sha256(image.read_bytes()).hexdigest(), opened["sha256"])

    def test_combined_emotion_and_speech_morphs_have_no_foldovers(self):
        pairs = {name: (landmarks(ANNOTATIONS[name])[1], speech_landmarks(name)[1]) for name in SPEECH_MOUTHS}
        for (an, (ar, ao)), (bn, (br, bo)) in itertools.combinations(pairs.items(), 2):
            for opening in (0, .2, .4, .6, .8, 1):
                a = [[r + (o - r) * opening for r, o in zip(rest, opened)] for rest, opened in zip(ar, ao)]
                b = [[r + (o - r) * opening for r, o in zip(rest, opened)] for rest, opened in zip(br, bo)]
                for emotion in (0, .2, .4, .6, .8, 1):
                    points = [[x + (y - x) * emotion for x, y in zip(pa, pb)] for pa, pb in zip(a, b)]
                    self.assertTrue(all(area(*(points[i] for i in tri)) > 0 for tri in self.triangles),
                                    (an, bn, opening, emotion))


class MorphAssetTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        environment = patch.dict("os.environ", {"PATIENT_ASSETS_DIR": str(self.root)})
        environment.start()
        self.addCleanup(environment.stop)
        self.image = self.root / "mia-wagner/appearance/face/default/face.png"
        self.image.parent.mkdir(parents=True)
        self.image.write_bytes(b"original portrait fixture")
        self.sidecar = self.image.with_suffix(".png.morph.json")
        self.sidecar.write_text(json.dumps({"version": 1, "image": "face.png",
            "sha256": hashlib.sha256(self.image.read_bytes()).hexdigest()}))

    def test_matching_sidecar_is_exposed_without_mixing_it_into_image_lookup(self):
        self.assertEqual(appearance_morph("mia-wagner", "face"), self.sidecar)
        self.assertIn("/appearance/face/morph?v=", patient_appearance("mia-wagner")["morphs"]["face"])
        self.assertNotIn("morphs", patient_appearance("unknown-patient"))

    def test_replaced_image_invalidates_precomputed_features(self):
        self.assertIsNotNone(appearance_morph("mia-wagner", "face"))
        self.image.write_bytes(b"a different portrait fixture")
        self.assertIsNone(appearance_morph("mia-wagner", "face"))
        self.assertNotIn("morphs", patient_appearance("mia-wagner"))

    def test_missing_corrupt_and_symlinked_metadata_is_ignored(self):
        self.sidecar.write_text("[]")
        self.assertIsNone(appearance_morph("mia-wagner", "face"))
        self.sidecar.write_text("{broken")
        self.assertIsNone(appearance_morph("mia-wagner", "face"))
        self.sidecar.unlink()
        self.sidecar.symlink_to(self.image)
        self.assertIsNone(appearance_morph("mia-wagner", "face"))
        self.assertIsNone(appearance_morph("../mia-wagner", "face"))
        self.assertIsNone(appearance_morph("mia-wagner", "body"))

    def speech_fixture(self):
        closed = self.root / "mia-wagner/appearance/face/nervous/face.png"
        closed.parent.mkdir(parents=True)
        closed.write_bytes(self.image.read_bytes())
        closed.with_suffix(".png.morph.json").write_text(self.sidecar.read_text())
        opened = closed.parent / "mouth/open.png"
        opened.parent.mkdir()
        opened.write_bytes(b"open mouth fixture")
        metadata = opened.with_suffix(".png.morph.json")
        metadata.write_text(json.dumps({"version": 1, "image": "open.png",
            "sha256": hashlib.sha256(opened.read_bytes()).hexdigest()}))
        return closed, opened, metadata

    def test_speech_assets_are_separate_from_normal_emotion_portraits(self):
        closed, opened, metadata = self.speech_fixture()
        self.assertEqual(speech_image("mia-wagner", "nervous", "open"), opened)
        self.assertEqual(speech_morph("mia-wagner", "nervous", "open"), metadata)
        appearance = patient_appearance("mia-wagner")
        self.assertIn("/appearance/nervous?v=", appearance["emotions"]["nervous"])
        self.assertIn("/appearance/nervous/mouth/open?v=", appearance["speech"]["nervous"]["image"])
        self.assertIn("/mouth/open/morph?v=", appearance["speech"]["nervous"]["morph"])
        for emotion, state in [("../nervous", "open"), ("nervous", "../open"), ("unknown", "open"), ("nervous", "closed")]:
            self.assertIsNone(speech_image("mia-wagner", emotion, state))
        opened.write_bytes(b"replacement mouth image")
        self.assertIsNone(speech_morph("mia-wagner", "nervous", "open"))
        self.assertNotIn("speech", patient_appearance("mia-wagner"))

    def test_speech_is_not_advertised_without_matching_resting_features(self):
        closed, _, _ = self.speech_fixture()
        closed.write_bytes(b"replacement resting face")
        self.assertNotIn("speech", patient_appearance("mia-wagner"))

    def default_speech_fixture(self):
        mouth = self.image.parent / "mouth/open.png"
        mouth.parent.mkdir()
        mouth.write_bytes(b"default speaking fixture")
        metadata = mouth.with_suffix(".png.morph.json")
        metadata.write_text(json.dumps({"version": 1, "image": "open.png",
            "sha256": hashlib.sha256(mouth.read_bytes()).hexdigest()}))
        return mouth

    def test_default_portrait_can_speak_before_an_emotion_has_been_assessed(self):
        mouth = self.default_speech_fixture()
        self.assertEqual(speech_image("mia-wagner", "face", "open"), mouth)
        self.assertIn("face", patient_appearance("mia-wagner")["speech"])
        self.assertIsNone(speech_image("mia-wagner", "default", "open"))

    def test_uncalibrated_neutral_uses_the_complete_default_speaking_pair(self):
        self.default_speech_fixture()
        neutral = self.image.parents[1] / "neutral/face.png"
        neutral.parent.mkdir()
        neutral.write_bytes(b"old neutral placeholder without morph or mouth")
        appearance = patient_appearance("mia-wagner")
        self.assertEqual(appearance["emotions"]["neutral"], appearance["face"])
        self.assertEqual(appearance["morphs"]["neutral"], appearance["morphs"]["face"])
        self.assertEqual(appearance["speech"]["neutral"], appearance["speech"]["face"])

        # A dedicated, calibrated neutral portrait still takes precedence.
        neutral.with_suffix(".png.morph.json").write_text(json.dumps({
            "version": 1, "image": neutral.name,
            "sha256": hashlib.sha256(neutral.read_bytes()).hexdigest(),
        }))
        appearance = patient_appearance("mia-wagner")
        self.assertIn("/appearance/neutral?", appearance["emotions"]["neutral"])
        self.assertIn("/appearance/neutral/morph?", appearance["morphs"]["neutral"])
        self.assertNotIn("neutral", appearance["speech"])

    @unittest.skipUnless(importlib.util.find_spec("fastapi") and importlib.util.find_spec("httpx"), "FastAPI not installed")
    def test_speech_http_routes_and_unknown_states(self):
        from fastapi.testclient import TestClient
        from backend.main import app
        self.speech_fixture()
        client = TestClient(app)
        base = "/api/personas/mia-wagner/appearance/nervous/mouth"
        self.assertEqual(client.get(f"{base}/open").content, b"open mouth fixture")
        self.assertEqual(client.get(f"{base}/open/morph").status_code, 200)
        self.assertEqual(client.get(f"{base}/closed").status_code, 404)
        self.assertEqual(client.get("/api/personas/unknown/appearance/nervous/mouth/open").status_code, 404)

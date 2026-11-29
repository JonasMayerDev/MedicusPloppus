import hashlib
import itertools
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from backend.patient_images import appearance_morph, patient_appearance
from scripts.precompute_face_morph import ANNOTATIONS, area, landmarks, triangulate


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

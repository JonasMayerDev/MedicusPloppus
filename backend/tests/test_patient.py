import unittest

from backend.patient.engine import build_setup, catalog, public_catalog
from backend.voice.providers.gpt_live import GPTLiveProvider
from backend.voice.providers.openai import OpenAIProvider


def settings(disease="contact_dermatitis", symptoms=None, **traits):
    disease_data = catalog()["disease_index"][disease]
    return {"disease_id": disease,
            "symptom_ids": symptoms if symptoms is not None else [s["id"] for s in disease_data["symptoms"]],
            "traits": traits}


class CatalogTests(unittest.TestCase):
    def test_catalog_is_consistent(self):
        data = catalog()
        self.assertEqual({s["id"] for s in data["specialties"]},
                         {"dermatology", "neurology", "psychology", "trauma"})
        for disease in data["diseases"]:
            with self.subTest(disease=disease["id"]):
                self.assertIn(disease["specialty"], data["specialty_index"])
                self.assertIn(disease["difficulty"], range(1, 6))
                self.assertEqual(sum(1 for s in disease["symptoms"] if s.get("chief")), 1)
                ids = [s["id"] for s in disease["symptoms"]]
                self.assertEqual(len(ids), len(set(ids)))
                for key in ("belief", "worry", "facts"):
                    self.assertTrue(disease[key])
        for specialty in data["specialties"]:
            self.assertGreaterEqual(sum(d["specialty"] == specialty["id"] for d in data["diseases"]), 3)

    def test_public_catalog_hides_prompt_material(self):
        data = public_catalog()
        text = str(data)
        self.assertNotIn("left_behavior", text)
        for disease in data["diseases"]:
            self.assertFalse({"belief", "worry", "facts"} & set(disease))
        self.assertNotIn("bottle of wine", text)  # hidden fact of the alcohol case
        self.assertNotIn("In your words", text)


class PromptTests(unittest.TestCase):
    def test_prompt_contains_case_and_hides_diagnosis(self):
        setup = build_setup(settings())
        self.assertEqual(setup.name, "Mike Brennan")
        self.assertIn("My hands itch like crazy", setup.instructions)
        self.assertIn("PRESENTING COMPLAINT", setup.instructions)
        self.assertNotIn("Occupational contact dermatitis", setup.instructions)
        self.assertNotIn("Symptoms you do NOT have", setup.instructions)

    def test_removed_symptoms_are_denied_and_chief_falls_back(self):
        setup = build_setup(settings(symptoms=["redness", "fissures"]))
        absent = setup.instructions.split("# Symptoms you do NOT have")[1].split("#")[0]
        self.assertIn("Itching of both hands", absent)
        present = setup.instructions.split("# Your symptoms (all true)")[1].split("#")[0]
        self.assertNotIn("itch like crazy", present)
        self.assertIn("[PRESENTING COMPLAINT] Redness", present)
        # The holiday fact depends on the removed "improvement on days off" symptom.
        self.assertNotIn("one-week holiday", setup.instructions)
        self.assertIn("one-week holiday", build_setup(settings()).instructions)

    def test_fact_requirements_reference_existing_symptoms(self):
        for disease in catalog()["diseases"]:
            ids = {s["id"] for s in disease["symptoms"]}
            for fact in disease["facts"]:
                self.assertIn(fact.get("requires", next(iter(ids))), ids)

    def test_traits_change_personality_disclosure_and_turn_taking(self):
        neutral = build_setup(settings())
        closed = build_setup(settings(talkativeness=0, trust=0, openness=0))
        talker = build_setup(settings(talkativeness=100, trust=100, openness=100))
        self.assertIn("personality is balanced", neutral.instructions)
        self.assertIn("Reserved (very strongly", closed.instructions)
        self.assertIn("Distrustful (very strongly", closed.instructions)
        self.assertIn("openness is low", closed.instructions)
        self.assertIn("openness is high", talker.instructions)
        self.assertIn("openness is medium", neutral.instructions)
        self.assertGreater(closed.silence_ms, neutral.silence_ms)
        self.assertLess(talker.silence_ms, neutral.silence_ms)
        self.assertNotIn("Distrustful", build_setup(settings(trust=55)).instructions)

    def test_invalid_settings_are_rejected(self):
        for bad in [
            {**settings(), "disease_id": "unknown"},
            settings(symptoms=[]),
            settings(symptoms=["tremor"]),
            settings(nonsense=50),
            settings(trust=101),
            settings(trust=True),
        ]:
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    build_setup(bad)

    def test_every_case_builds(self):
        for disease in catalog()["diseases"]:
            with self.subTest(disease=disease["id"]):
                setup = build_setup(settings(disease["id"]))
                self.assertIn(disease["patient"]["name"], setup.instructions)
                self.assertNotIn(disease["name"], setup.instructions)

    def test_providers_use_patient_setup(self):
        setup = build_setup(settings(talkativeness=100))
        realtime = OpenAIProvider().configuration(setup)
        self.assertEqual(realtime["instructions"], setup.instructions)
        self.assertEqual(realtime["audio"]["input"]["turn_detection"]["silence_duration_ms"], setup.silence_ms)
        live = GPTLiveProvider().configuration(setup)
        self.assertIn(setup.instructions, live["instructions"])
        self.assertIn(setup.instructions, live["delegation"]["responses"]["instructions"])


if __name__ == "__main__":
    unittest.main()

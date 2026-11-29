import importlib.util
import os
import tempfile
import unittest
from unittest.mock import patch

from backend.consultations import (DIAGNOSIS_PENDING, EVALUATION, IN_CONVERSATION, ConsultationError,
                                   ConsultationStore, summary)
from backend.voice.patient import persona, persona_prompt, personas, resume_prompt


def entry(id, role="user", text="Hello", final=True):
    return {"type": "transcript", "item_id": id, "role": role, "text": text,
            "final": final, "interrupted": False, "sequence": 1}


class ConsultationStoreTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.store = ConsultationStore(self.directory.name)
        self.consultation = self.store.create("Cough", "Dr. Test", persona("mia-wagner"))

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

    def test_patient_leaving_is_recorded_once_and_still_allows_finishing(self):
        id = self.consultation["id"]
        left = self.store.patient_left(id, "  Fühlt sich   beleidigt ", "v1:call1")
        self.assertEqual(left["patient_left"]["reason"], "Fühlt sich beleidigt")
        again = self.store.patient_left(id, "other", "v1:call2")
        self.assertEqual(again["patient_left"]["request_id"], "v1:call1")
        self.store.merge_transcript(id, "v1", [entry("live-assistant-1", "assistant", "Auf Wiedersehen!")])
        self.assertEqual(self.store.get(id)["transcript"][-1]["text"], "Auf Wiedersehen!")
        self.assertEqual(self.store.finish(id)["status"], DIAGNOSIS_PENDING)
        with self.assertRaises(ConsultationError):
            self.store.patient_left(id, "late", "v2:call1")

    def test_persona_gender_comes_from_front_matter(self):
        self.assertEqual(persona("mia-wagner")["gender"], "female")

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
        second = self.store.create("Second", "", persona("mia-wagner"))
        self.assertEqual([c["id"] for c in self.store.list()][0], second["id"])
        self.assertNotIn("transcript", summary(second))

    def test_emotions_persist_with_transcripts_and_are_deduplicated_across_connections(self):
        id = self.consultation["id"]
        def decision(emotion, sequence=1):
            return {"type": "emotion.updated", "decision_id": f"emotion-{sequence}",
                    "emotion": emotion, "model": "gpt-6-luna", "sequence": sequence}
        events = [decision("angry", 2), decision("sad", 1)]
        self.store.merge_transcript(id, "v1", [entry("u1")], events)
        self.store.merge_transcript(id, "v1", [entry("u1")], events)
        saved = ConsultationStore(self.directory.name).get(id)
        self.assertEqual(saved["emotion"], "angry")
        self.assertEqual([event["emotion"] for event in saved["emotion_events"]], ["sad", "angry"])
        self.store.merge_transcript(id, "v2", [], [decision("happy")])
        self.assertEqual(self.store.get(id)["emotion"], "happy")
        self.assertEqual(len(self.store.get(id)["emotion_events"]), 3)
        self.store.finish(id)
        self.store.merge_transcript(id, "v3", [], [decision("dead")])
        self.assertEqual(self.store.get(id)["emotion"], "happy")

    def test_existing_consultation_files_work_without_emotion_fields(self):
        old = {key: value for key, value in self.consultation.items() if key not in ("emotion", "emotion_events")}
        self.store._write(old)
        self.store.merge_transcript(old["id"], "v1", [entry("u1")])
        saved = self.store.get(old["id"])
        self.assertEqual(saved["transcript"][0]["text"], "Hello")
        self.assertEqual(saved["emotion_events"], [])

    def test_unknown_or_malformed_ids_raise_key_error(self):
        for id in ["0" * 32, "../../etc/passwd", "abc"]:
            with self.assertRaises(KeyError):
                self.store.get(id)


class ResumePromptTests(unittest.TestCase):
    def test_resume_prompt_contains_previous_conversation(self):
        self.assertEqual(resume_prompt("mia-wagner", []), persona_prompt("mia-wagner"))
        prompt = resume_prompt("mia-wagner", [
            {"role": "user", "text": "How long have you had the cough?"},
            {"role": "assistant", "text": "About three days."},
            {"role": "user", "text": "  "},
        ])
        self.assertIn("Doctor: How long have you had the cough?", prompt)
        self.assertIn("You: About three days.", prompt)
        self.assertIn("resuming", prompt)

    def test_every_prompt_file_is_a_persona(self):
        from backend.voice.patient import PROMPT_DIR
        files = sorted(PROMPT_DIR.glob("prompt_patient_*.md"))
        self.assertEqual(len(personas()), len(files))
        mia = persona("mia-wagner")
        self.assertEqual((mia["name"], mia["age"]), ("Mia Wagner", 27))
        self.assertTrue(persona_prompt("mia-wagner").startswith("# ROLLE"))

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
        self.assertEqual(c.get("/api/personas").json()[0]["name"], "Mia Wagner")
        created = c.post("/api/consultations", json={"persona_id": "mia-wagner", "doctor": "Dr. A"}).json()
        self.assertEqual(created["title"], "Consultation with Mia Wagner")
        voice = c.post("/api/voice/sessions", json={"consultation_id": created["id"]}).json()
        emotion = {"type": "emotion.updated", "decision_id": "emotion-1", "model": "gpt-6-luna", "emotion": "sad", "sequence": 1}
        c.post(f"/api/voice/sessions/{voice['session_id']}/events", json={"events": [entry("u1"), emotion]})
        self.assertEqual(c.get(f"/api/consultations/{created['id']}").json()["transcript"][0]["text"], "Hello")
        saved = c.get(f"/api/consultations/{created['id']}").json()
        self.assertEqual(saved["emotion"], "sad")
        self.assertEqual(len(saved["emotion_events"]), 1)
        resumed = c.post("/api/voice/sessions", json={"consultation_id": created["id"]}).json()
        self.assertIn("Doctor: Hello", resumed["connection"]["session"]["instructions"])
        self.assertIn(resume_prompt("mia-wagner", []), resumed["emotion_decision"]["patient_text"])
        self.assertIn("Doctor: Hello", resumed["emotion_decision"]["patient_text"])
        self.assertEqual(resumed["emotion_decision"]["initial_emotion"], "sad")
        self.assertEqual(c.get(f"/api/voice/sessions/{resumed['session_id']}").json()["emotion"], "sad")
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

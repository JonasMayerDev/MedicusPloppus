import os
import unittest
from unittest.mock import patch

from backend.voice.patient import default_prompt
from backend.voice.providers.factory import create_provider
from backend.voice.providers.gpt_live import GPTLiveProvider
from backend.voice.providers.openai import OpenAIProvider
from backend.voice.sessions import Session, SessionStore
from backend.voice.emotion import EMOTIONS, decision_configuration


def transcript(id="u1", sequence=1, text="Hello", role="user", final=False):
    return {"type": "transcript", "item_id": id, "role": role, "text": text,
            "sequence": sequence, "final": final, "interrupted": False}


def emotion_event(emotion="sad", decision_id="call1", sequence=1):
    return {"type": "emotion.updated", "model": "gpt-6-luna", "decision_id": decision_id,
            "emotion": emotion, "sequence": sequence}


class SessionTests(unittest.TestCase):
    def setUp(self):
        self.session = Session("gpt_live", {"instructions": "patient"})

    def test_updates_are_snapshots_and_delayed_duplicates_are_ignored(self):
        self.session.record([transcript(sequence=2, text="Hello Alex.")])
        self.session.record([transcript(sequence=1, text="Hello"), transcript(sequence=2, text="duplicate")])
        self.assertEqual(self.session.transcripts["u1"]["text"], "Hello Alex.")
        self.session.record([transcript(sequence=3, text="Hello Alex!", final=True)])
        self.assertTrue(self.session.transcripts["u1"]["final"])

    def test_final_snapshot_repairs_missing_intermediate_updates(self):
        self.session.record([transcript(sequence=1)])
        self.session.record([transcript(sequence=10, text="Complete final transcript", final=True)], close=True)
        self.assertTrue(self.session.closed)
        self.assertEqual(self.session.transcripts["u1"]["text"], "Complete final transcript")

    def test_close_is_idempotent_and_later_updates_are_rejected(self):
        self.session.record([transcript()], close=True)
        self.session.record([transcript()], close=True)
        with self.assertRaisesRegex(ValueError, "closed"):
            self.session.record([transcript(sequence=2)])

    def test_transcripts_are_logged_with_session_and_role(self):
        with self.assertLogs("backend.voice.sessions", level="INFO") as log:
            self.session.record([transcript(text="Three days of coughing")])
        self.assertIn(self.session.id, log.output[0])
        self.assertIn("role=user", log.output[0])
        self.assertIn("Three days of coughing", log.output[0])

    def test_audio_or_key_fields_are_never_accepted(self):
        for invalid in [
            {"type": "audio.append", "audio": "AAAA"},
            {**transcript(), "api_key": "secret"},
            {**transcript(), "sequence": True},
            {**transcript(), "role": "system"},
            {**transcript(), "text": "x" * 100001},
        ]:
            with self.subTest(invalid=list(invalid)):
                with self.assertRaises(ValueError):
                    self.session.record([invalid])
        self.assertEqual(self.session.transcripts, {})

    def test_invalid_batch_is_atomic(self):
        with self.assertRaises(ValueError):
            self.session.record([transcript(), {**transcript(id="a1"), "role": "system"}])
        self.assertEqual(self.session.transcripts, {})

    def test_existing_message_cannot_change_speaker(self):
        self.session.record([transcript()])
        with self.assertRaisesRegex(ValueError, "role"):
            self.session.record([transcript(sequence=2, role="assistant")])

    def test_sessions_are_isolated(self):
        store = SessionStore()
        a = store.create("gpt_live", {})
        b = store.create("gpt_live", {})
        a.record([transcript()])
        self.assertNotEqual(a.id, b.id)
        self.assertEqual(store.get(b.id).transcripts, {})

    def test_expired_sessions_are_removed(self):
        store = SessionStore(ttl=10)
        session = store.create("gpt_live", {})
        session.created_at -= 11
        with self.assertRaises(KeyError):
            store.get(session.id)

    def test_capacity_preserves_active_sessions_and_discards_closed_ones(self):
        store = SessionStore(capacity=1)
        session = store.create("gpt_live", {})
        with self.assertRaisesRegex(ValueError, "active"):
            store.create("gpt_live", {})
        session.record([], close=True)
        next_session = store.create("gpt_live", {})
        self.assertEqual(list(store.sessions), [next_session.id])

    def test_all_supported_emotions_are_stored_and_logged(self):
        for sequence, emotion in enumerate(EMOTIONS, 1):
            with self.assertLogs("backend.voice.sessions", level="INFO") as log:
                self.session.record([emotion_event(emotion, f"call{sequence}", sequence)])
            self.assertEqual(self.session.emotion, emotion)
            self.assertIn(f"emotion={emotion}", log.output[0])
            self.assertIn("model=gpt-6-luna", log.output[0])
        self.assertEqual(len(self.session.emotion_events), len(EMOTIONS))

    def test_duplicate_decision_is_not_logged_or_applied_twice(self):
        event = emotion_event()
        with self.assertLogs("backend.voice.sessions", level="INFO") as log:
            self.session.record([event])
            self.session.record([event, {**event, "sequence": 99}])
        self.assertEqual(len(log.output), 1)
        self.assertEqual(len(self.session.emotion_events), 1)
        self.assertEqual(self.session.emotion_sequence, 1)

    def test_delayed_emotion_does_not_override_newer_state(self):
        self.session.record([emotion_event("happy", "new", 2)])
        self.session.record([emotion_event("sad", "old", 1)])
        self.assertEqual(self.session.emotion, "happy")
        self.assertEqual(len(self.session.emotion_events), 2)

    def test_invalid_emotion_events_reject_entire_batch(self):
        for invalid in [emotion_event("bored"), {**emotion_event(), "model": ""},
                        {**emotion_event(), "extra": "unexpected"}, emotion_event(decision_id="")]:
            with self.assertRaises(ValueError):
                self.session.record([transcript(), invalid])
        self.assertEqual(self.session.transcripts, {})
        self.assertEqual(self.session.emotion_events, {})
        self.assertIsNone(self.session.emotion)

    def test_final_snapshot_can_repair_missing_emotion_event(self):
        self.session.record([transcript(final=True), emotion_event("angry")], close=True)
        self.session.record([emotion_event("angry")], close=True)
        self.assertTrue(self.session.closed)
        self.assertEqual(self.session.emotion, "angry")
        self.assertEqual(len(self.session.emotion_events), 1)

    def test_existing_decision_cannot_change_result(self):
        self.session.record([emotion_event("sad")])
        with self.assertRaisesRegex(ValueError, "cannot change"):
            self.session.record([emotion_event("dead")])
        self.assertEqual(self.session.emotion, "sad")


class ConfigurationTests(unittest.TestCase):
    def test_live_patient_and_reasoning_are_backend_owned(self):
        with patch.dict(os.environ, {}, clear=True):
            provider = GPTLiveProvider()
            config = provider.configuration()
        self.assertIn(default_prompt(), config["instructions"])
        self.assertIn(default_prompt(), config["delegation"]["responses"]["instructions"])
        self.assertEqual(config["audio"]["output"]["voice"], "gleam")
        self.assertNotIn("format", config["audio"])
        self.assertEqual(provider.connection(config), {
            "type": "live_direct", "url": "https://api.openai.com/v1/live/sessions", "session": config,
        })

    def test_realtime_configuration_is_ga_without_audio_proxy_formats(self):
        with patch.dict(os.environ, {}, clear=True):
            provider = OpenAIProvider()
            config = provider.configuration()
        self.assertEqual(config["type"], "realtime")
        self.assertIn(default_prompt(), config["instructions"])
        self.assertTrue(config["audio"]["input"]["turn_detection"]["interrupt_response"])
        self.assertEqual(provider.connection(config)["type"], "realtime_direct")
        self.assertNotIn("format", config["audio"]["input"])

    def test_configuration_does_not_include_api_keys(self):
        with patch.dict(os.environ, {"OPENAI_API_KEY": "private-backend-key"}):
            for provider in [GPTLiveProvider(), OpenAIProvider()]:
                config = provider.configuration("Custom patient")
                self.assertIn("Custom patient", config["instructions"])
                self.assertNotIn("private-backend-key", str(config))

    def test_factory_selects_both_existing_providers(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertIsInstance(create_provider(), GPTLiveProvider)
        with patch.dict(os.environ, {"VOICE_PROVIDER": "openai_realtime"}):
            self.assertIsInstance(create_provider(), OpenAIProvider)
        with patch.dict(os.environ, {"VOICE_PROVIDER": "wrong"}):
            with self.assertRaises(ValueError):
                create_provider()

    def test_emotions_use_independent_backend_config_instead_of_voice_tools(self):
        with patch.dict(os.environ, {}, clear=True):
            decision = decision_configuration()
        self.assertEqual(decision["model"], "gpt-6-luna")
        self.assertEqual(decision["interval_ms"], 2000)
        self.assertEqual([choice["value"] for choice in decision["question"]["choices"]], list(EMOTIONS))
        live = GPTLiveProvider().configuration()
        self.assertEqual([tool["name"] for tool in live["delegation"]["responses"]["tools"]], ["set_diagnostic_permission", "leave_consultation"])
        self.assertIn("session.close", live["client"]["data_channel"]["allowed_client_events"])
        self.assertNotIn("set_patient_emotion", str(OpenAIProvider().configuration()))

    def test_emotion_model_is_configurable_without_a_backend_key(self):
        with patch.dict(os.environ, {"OPENAI_EMOTION_MODEL": "custom-decision-model"}, clear=True):
            self.assertEqual(decision_configuration()["model"], "custom-decision-model")

    def test_emotions_start_neutral_and_require_clear_evidence(self):
        config = decision_configuration("Patient")
        self.assertEqual(config["initial_emotion"], "neutral")
        self.assertEqual(config["min_emotion_probability"], 0.65)
        self.assertIn("neutral", [choice["value"] for choice in config["question"]["choices"]])
        self.assertEqual(decision_configuration("Patient", "sad")["initial_emotion"], "sad")

    def test_emotion_assessment_receives_patient_text_and_previous_emotion(self):
        config = decision_configuration("A reserved patient afraid of hospitals", "sad")
        self.assertEqual(config["patient_text"], "A reserved patient afraid of hospitals")
        self.assertEqual(config["initial_emotion"], "sad")
        self.assertIn("realistically", config["question"]["instructions"])

    def test_consultation_instructions_override_default_patient_for_both_providers(self):
        with patch.dict(os.environ, {"OPENAI_LIVE_INSTRUCTIONS": "Default live override"}):
            for provider in [GPTLiveProvider(), OpenAIProvider()]:
                config = provider.configuration("Selected patient with previous conversation")
                self.assertIn("Selected patient with previous conversation", config["instructions"])
                self.assertNotIn("Default", config["instructions"])

    def test_voice_matches_persona_gender_for_both_providers(self):
        with patch.dict(os.environ, {}, clear=True):
            live, realtime = GPTLiveProvider(), OpenAIProvider()
            self.assertEqual(live.configuration("Patient", "female")["audio"]["output"]["voice"], "gleam")
            self.assertEqual(live.configuration("Patient", "male")["audio"]["output"]["voice"], "meridian")
            self.assertEqual(realtime.configuration("Patient", "female")["audio"]["output"]["voice"], "marin")
            self.assertEqual(realtime.configuration("Patient", "male")["audio"]["output"]["voice"], "cedar")
        with patch.dict(os.environ, {"OPENAI_LIVE_VOICE_MALE": "custom-male"}, clear=True):
            self.assertEqual(GPTLiveProvider().configuration("Patient", "male")["audio"]["output"]["voice"], "custom-male")

    def test_default_persona_gender_selects_voice(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(GPTLiveProvider().configuration()["audio"]["output"]["voice"], "gleam")

    def test_patient_can_leave_with_both_providers(self):
        live = GPTLiveProvider().configuration("Patient")
        self.assertIn("leave_consultation", live["delegation"]["responses"]["instructions"])
        self.assertIn("walk out", live["instructions"])
        realtime = OpenAIProvider().configuration("Patient")
        self.assertIn("leave_consultation", [tool["name"] for tool in realtime["tools"]])


if __name__ == "__main__":
    unittest.main()

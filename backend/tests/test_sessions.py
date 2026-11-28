import os
import unittest
from unittest.mock import patch

from backend.voice.patient import PATIENT_PROMPT
from backend.voice.providers.factory import create_provider
from backend.voice.providers.gpt_live import GPTLiveProvider
from backend.voice.providers.openai import OpenAIProvider
from backend.voice.sessions import Session, SessionStore


def transcript(id="u1", sequence=1, text="Hello", role="user", final=False):
    return {"type": "transcript", "item_id": id, "role": role, "text": text,
            "sequence": sequence, "final": final, "interrupted": False}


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


class ConfigurationTests(unittest.TestCase):
    def test_live_patient_and_reasoning_are_backend_owned(self):
        with patch.dict(os.environ, {}, clear=True):
            provider = GPTLiveProvider()
            config = provider.configuration()
        self.assertIn(PATIENT_PROMPT, config["instructions"])
        self.assertIn(PATIENT_PROMPT, config["delegation"]["responses"]["instructions"])
        self.assertEqual(config["audio"]["output"]["voice"], "stone")
        self.assertNotIn("format", config["audio"])
        self.assertEqual(provider.connection(config), {
            "type": "live_direct", "url": "https://api.openai.com/v1/live/sessions", "session": config,
        })

    def test_realtime_configuration_is_ga_without_audio_proxy_formats(self):
        with patch.dict(os.environ, {}, clear=True):
            provider = OpenAIProvider()
            config = provider.configuration()
        self.assertEqual(config["type"], "realtime")
        self.assertEqual(config["instructions"], PATIENT_PROMPT)
        self.assertTrue(config["audio"]["input"]["turn_detection"]["interrupt_response"])
        self.assertEqual(provider.connection(config)["type"], "realtime_direct")
        self.assertNotIn("format", config["audio"]["input"])

    def test_configuration_does_not_include_api_keys(self):
        with patch.dict(os.environ, {"OPENAI_API_KEY": "private-backend-key", "PATIENT_SYSTEM_PROMPT": "Custom patient"}):
            for provider in [GPTLiveProvider(), OpenAIProvider()]:
                config = provider.configuration()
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


if __name__ == "__main__":
    unittest.main()

"""Backend-owned GPT Live WebRTC configuration."""

import os

from backend.voice.patient import PATIENT_PROMPT


class GPTLiveProvider:
    name = "gpt_live"

    def configuration(self, setup=None):
        patient = setup.instructions if setup else os.getenv("PATIENT_SYSTEM_PROMPT", PATIENT_PROMPT)
        voice = patient + "\nDelegate questions needing reasoning to the backend. Stay in the patient role."
        reasoning = patient + "\nReturn a concise answer for the patient to say. Preserve the patient history."
        if not setup:
            # Env overrides only apply to the default patient; a UI-configured patient always wins.
            voice = os.getenv("OPENAI_LIVE_INSTRUCTIONS", voice)
            reasoning = os.getenv("OPENAI_LIVE_BACKEND_INSTRUCTIONS", reasoning)
        return {
            "store": False,
            "model": os.getenv("OPENAI_LIVE_MODEL", "gpt-live-1.1"),
            "instructions": voice,
            "audio": {"output": {"voice": os.getenv("OPENAI_LIVE_VOICE", "stone")}},
            "delegation": {
                "type": "responses",
                "responses": {
                    "max_output_tokens": 512,
                    "instructions": reasoning,
                    "tools": [],
                    "model": os.getenv("OPENAI_LIVE_BACKEND_MODEL", "gpt-6-luna"),
                },
            },
            "client": {"data_channel": {"allowed_client_events": ["session.close"],
                                        "allowed_server_events": "all"}},
        }

    def connection(self, session):
        return {"type": "live_direct", "url": "https://api.openai.com/v1/live/sessions", "session": session}

"""Backend-owned Realtime GA WebRTC configuration."""

import os

from backend.voice.patient import PATIENT_PROMPT


class OpenAIProvider:
    name = "openai_realtime"

    def configuration(self, patient=None):
        instructions = patient.instructions if patient else os.getenv("PATIENT_SYSTEM_PROMPT", PATIENT_PROMPT)
        silence = patient.silence_ms if patient else 500
        return {
            "type": "realtime",
            "model": os.getenv("OPENAI_REALTIME_MODEL", "gpt-realtime-2.1"),
            "instructions": instructions,
            "output_modalities": ["audio"],
            "audio": {
                "input": {
                    "transcription": {"model": os.getenv("OPENAI_TRANSCRIPTION_MODEL", "gpt-4o-mini-transcribe")},
                    "turn_detection": {
                        "type": "server_vad", "threshold": 0.5,
                        "prefix_padding_ms": 300, "silence_duration_ms": silence,
                        "create_response": True, "interrupt_response": True,
                    },
                },
                "output": {"voice": os.getenv("OPENAI_VOICE", "marin")},
            },
        }

    def connection(self, session):
        return {"type": "realtime_direct", "url": "https://api.openai.com/v1/realtime/calls", "session": session}

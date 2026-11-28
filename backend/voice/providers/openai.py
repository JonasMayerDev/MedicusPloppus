"""Backend-owned Realtime GA WebRTC configuration."""

import os

from backend.voice.patient import PATIENT_PROMPT
from backend.diagnostics import CONSENT_INSTRUCTIONS, consent_tool


class OpenAIProvider:
    name = "openai_realtime"

    def configuration(self, instructions=None):
        return {
            "type": "realtime",
            "model": os.getenv("OPENAI_REALTIME_MODEL", "gpt-realtime-2.1"),
            "instructions": (instructions or os.getenv("PATIENT_SYSTEM_PROMPT", PATIENT_PROMPT)) + "\n" + CONSENT_INSTRUCTIONS,
            "tools": [consent_tool(strict=False)],
            "tool_choice": "auto",
            "output_modalities": ["audio"],
            "audio": {
                "input": {
                    "transcription": {"model": os.getenv("OPENAI_TRANSCRIPTION_MODEL", "gpt-4o-mini-transcribe")},
                    "turn_detection": {
                        "type": "server_vad", "threshold": 0.5,
                        "prefix_padding_ms": 300, "silence_duration_ms": 500,
                        "create_response": True, "interrupt_response": True,
                    },
                },
                "output": {"voice": os.getenv("OPENAI_VOICE", "marin")},
            },
        }

    def connection(self, session):
        return {"type": "realtime_direct", "url": "https://api.openai.com/v1/realtime/calls", "session": session}

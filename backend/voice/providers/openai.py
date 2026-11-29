"""Backend-owned Realtime GA WebRTC configuration."""

import os

from backend.voice.patient import default_persona, default_prompt
from backend.voice.leave import LEAVE_INSTRUCTIONS, leave_tool
from backend.voice.realism import PATIENT_REALISM
from backend.voice.voices import voice_for
from backend.diagnostics import CONSENT_INSTRUCTIONS, consent_tool


class OpenAIProvider:
    name = "openai_realtime"

    def configuration(self, instructions=None, gender=None):
        if not instructions:
            gender = (default_persona() or {}).get("gender")
        return {
            "type": "realtime",
            "model": os.getenv("OPENAI_REALTIME_MODEL", "gpt-realtime-2.1"),
            "instructions": "\n\n".join([instructions or default_prompt(), PATIENT_REALISM, CONSENT_INSTRUCTIONS, LEAVE_INSTRUCTIONS]),
            "tools": [consent_tool(strict=False), leave_tool(strict=False)],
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
                "output": {"voice": voice_for(self.name, gender)},
            },
        }

    def connection(self, session):
        return {"type": "realtime_direct", "url": "https://api.openai.com/v1/realtime/calls", "session": session}

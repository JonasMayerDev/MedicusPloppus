"""OpenAI Realtime GA wire format stays entirely inside this adapter."""

import asyncio
import json
import math
import os
from urllib.parse import urlencode
from uuid import uuid4

PATIENT_PROMPT = """You are Alex Morgan, a 42-year-old patient in a teaching consultation.
Speak naturally in English to a medical student. You have had a dry cough and a
mild fever for three days. You have no chronic conditions, take no regular
medications and have no known allergies. Answer briefly as the patient, keep
these facts consistent, and let the student lead the conversation. Do not act
as a doctor or explain this role-play. Wait for the student to speak first."""


class OpenAIProvider:
    def __init__(self):
        self.ws = None
        self.transcripts: dict[str, dict] = {}
        self.audio_parts: dict[tuple[str, int], int] = {}
        self.blocked_responses: set[str] = set()
        self.interrupts: dict[str, dict] = {}
        self.active_response: str | None = None

    def configuration(self):
        return {
            "type": "session.update",
            "session": {
                "type": "realtime",
                "model": os.getenv("OPENAI_REALTIME_MODEL", "gpt-realtime-2.1"),
                "instructions": os.getenv("PATIENT_SYSTEM_PROMPT", PATIENT_PROMPT),
                "output_modalities": ["audio"],
                "audio": {
                    "input": {
                        "format": {"type": "audio/pcm", "rate": 24000},
                        "transcription": {"model": os.getenv("OPENAI_TRANSCRIPTION_MODEL", "gpt-4o-mini-transcribe")},
                        "turn_detection": {
                            "type": "server_vad", "threshold": 0.5,
                            "prefix_padding_ms": 300, "silence_duration_ms": 500,
                            "create_response": True, "interrupt_response": True,
                        },
                    },
                    "output": {
                        "format": {"type": "audio/pcm", "rate": 24000},
                        "voice": os.getenv("OPENAI_VOICE", "marin"),
                    },
                },
            },
        }

    async def __aenter__(self):
        from websockets.asyncio.client import connect

        key = os.getenv("OPENAI_API_KEY", "").strip()
        if not key or key == "your-openai-api-key":
            raise ValueError("OPENAI_API_KEY missing in backend/.env")
        query = urlencode({"model": self.configuration()["session"]["model"]})
        self.ws = await connect(
            f"wss://api.openai.com/v1/realtime?{query}",
            additional_headers={"Authorization": f"Bearer {key}"},
            open_timeout=15, close_timeout=3, max_size=2**22,
        )
        try:
            await self.send(self.configuration())
            # Do not let the frontend stream before GA session config is accepted.
            async with asyncio.timeout(15):
                while True:
                    event = json.loads(await self.ws.recv())
                    if event["type"] == "session.updated":
                        return self
                    if event["type"] == "error":
                        raise RuntimeError("OpenAI session configuration rejected")
        except BaseException:
            await self.ws.close()
            raise

    async def __aexit__(self, *args):
        if self.ws:
            await self.ws.close()

    async def send(self, event):
        await self.ws.send(json.dumps(event))

    async def audio(self, data):
        await self.send({"type": "input_audio_buffer.append", "audio": data})

    async def playback_cleared(self, interrupt_id, items):
        candidates = self.interrupts.pop(interrupt_id, None)
        if candidates is None:
            return  # Duplicate or stale acknowledgements cannot truncate a new turn.
        seen = set()
        for item in items:
            if not isinstance(item, dict):
                raise ValueError("Invalid playback item")
            key = (item.get("item_id"), item.get("content_index"))
            played = item.get("played_ms")
            if key not in candidates or key in seen:
                continue
            if isinstance(played, bool) or not isinstance(played, (int, float)) or not math.isfinite(played):
                raise ValueError("Invalid played duration")
            seen.add(key)
            # Clamp to the audio we actually sent, avoiding provider range errors.
            await self.send({
                "type": "conversation.item.truncate", "item_id": key[0],
                "content_index": key[1],
                "audio_end_ms": min(max(0, int(played)), candidates[key] // 24),
            })

    async def events(self):
        yield {"type": "session.ready", "sample_rate": 24000}
        async for raw in self.ws:
            for event in self.translate(json.loads(raw)):
                yield event

    def transcript(self, item_id, role, text=None, delta="", final=False, interrupted=False):
        entry = self.transcripts.setdefault(item_id, {
            "type": "transcript", "item_id": item_id, "role": role,
            "text": "", "final": False, "interrupted": False,
        })
        if entry["interrupted"]:
            return []
        entry.update(text=text if text is not None else entry["text"] + delta,
                     final=final, interrupted=interrupted)
        return [entry.copy()]

    def translate(self, event):
        kind = event["type"]
        if kind == "response.created":
            self.active_response = event["response"]["id"]
        elif kind == "input_audio_buffer.speech_started":
            if self.active_response:
                self.blocked_responses.add(self.active_response)
            interrupt_id = uuid4().hex
            # Includes already generated audio still queued in the browser, even
            # when response.done arrived long before playback finished.
            self.interrupts[interrupt_id] = self.audio_parts.copy()
            self.audio_parts.clear()
            result = [{"type": "playback.clear", "interrupt_id": interrupt_id},
                      {"type": "speech.started", "item_id": event["item_id"]}]
            result += self.transcript(event["item_id"], "user")
            return result
        elif kind == "input_audio_buffer.speech_stopped":
            return [{"type": "speech.stopped"}]
        elif kind == "response.output_audio.delta":
            if event["response_id"] in self.blocked_responses:
                return []
            import base64
            key = (event["item_id"], event["content_index"])
            self.audio_parts[key] = self.audio_parts.get(key, 0) + len(base64.b64decode(event["delta"])) // 2
            return [{"type": "audio.delta", "item_id": key[0], "content_index": key[1], "audio": event["delta"]}]
        elif kind in ("response.output_audio_transcript.delta", "response.output_audio_transcript.done"):
            if event["response_id"] in self.blocked_responses:
                return []
            return self.transcript(event["item_id"], "assistant", text=event.get("transcript"),
                                   delta=event.get("delta", ""), final=kind.endswith(".done"))
        elif kind in ("conversation.item.input_audio_transcription.delta", "conversation.item.input_audio_transcription.completed"):
            return self.transcript(event["item_id"], "user", text=event.get("transcript"),
                                   delta=event.get("delta", ""), final=kind.endswith(".completed"))
        elif kind == "conversation.item.truncated":
            entry = self.transcripts.get(event["item_id"])
            if entry:
                return self.transcript(event["item_id"], "assistant", final=True, interrupted=True)
        elif kind == "response.done":
            response = event["response"]
            if response["id"] == self.active_response:
                self.active_response = None
            if response["status"] == "failed":
                return [{"type": "error", "message": "The voice response failed. Please restart the session."}]
        elif kind == "conversation.item.input_audio_transcription.failed":
            return [{"type": "error", "message": "User transcription failed. Please restart the session."}]
        elif kind == "error":
            # Intentionally omit raw provider data (may echo session instructions).
            raise RuntimeError("OpenAI realtime event error")
        return []

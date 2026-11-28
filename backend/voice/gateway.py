"""Provider-independent browser protocol and per-connection transcript state."""

import asyncio
import base64
import json
import logging
from dataclasses import dataclass, field
from typing import AsyncIterator, Protocol
from uuid import uuid4

logger = logging.getLogger(__name__)


class VoiceProvider(Protocol):
    async def __aenter__(self): ...
    async def __aexit__(self, *args): ...
    def events(self) -> AsyncIterator[dict]: ...
    async def audio(self, data: str): ...
    async def playback_cleared(self, interrupt_id: str, items: list[dict]): ...


@dataclass
class VoiceSession:
    websocket: object
    provider: VoiceProvider
    session_id: str = field(default_factory=lambda: uuid4().hex)
    transcripts: dict[str, dict] = field(default_factory=dict)
    ready: bool = False

    async def run(self):
        # Starting upstream inside its own task makes Stop/disconnect cancel even
        # a pending DNS/TLS/session handshake.
        tasks = [asyncio.create_task(self.from_browser()), asyncio.create_task(self.from_provider())]
        close_code = 1000
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        except Exception as exc:
            close_code = 1011
            # Never log exception payloads: upstream handshake errors may contain headers.
            logger.error("session=%s voice failure=%s", self.session_id, type(exc).__name__)
            try:
                await self.websocket.send_json({
                    "type": "error",
                    "message": "Voice session failed. Check the backend API key, model and connection.",
                })
            except Exception:
                pass  # Browser may already have disconnected.
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            try:
                await self.websocket.close(code=close_code)
            except (RuntimeError, OSError):
                pass
            logger.info("session=%s closed transcript_items=%d", self.session_id, len(self.transcripts))

    async def from_browser(self):
        while True:
            frame = await self.websocket.receive()
            if frame["type"] == "websocket.disconnect":
                return
            raw = frame.get("text")
            if raw is None or len(raw) > 100_000:
                raise ValueError("Expected a small JSON text frame")
            event = json.loads(raw)
            if not isinstance(event, dict):
                raise ValueError("Expected an object")
            kind = event.get("type")
            if kind == "stop":
                return
            if kind == "audio.append":
                audio = event.get("audio")
                if not isinstance(audio, str):
                    raise ValueError("Expected base64 PCM16")
                pcm = base64.b64decode(audio, validate=True)
                if not pcm or len(pcm) % 2:
                    raise ValueError("Expected complete PCM16 samples")
                if self.ready:
                    await self.provider.audio(audio)
            elif kind == "playback.cleared":
                items = event.get("items")
                if not isinstance(items, list) or len(items) > 64:
                    raise ValueError("Invalid playback report")
                await self.provider.playback_cleared(event.get("interrupt_id"), items)
            else:
                raise ValueError("Unknown browser event")

    async def from_provider(self):
        async with self.provider:
            async for event in self.provider.events():
                if event["type"] == "session.ready":
                    self.ready = True
                    event = {**event, "session_id": self.session_id}
                elif event["type"] == "transcript":
                    self.transcripts[event["item_id"]] = event.copy()
                    logger.info("session=%s role=%s item=%s final=%s text=%s",
                                self.session_id, event["role"], event["item_id"],
                                event["final"], event["text"])
                await self.websocket.send_json(event)

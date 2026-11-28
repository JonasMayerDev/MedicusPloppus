"""Offline end-to-end protocol tests: real gateway/adapter, simulated wire peers."""

import asyncio
import base64
import json
import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from backend.voice.gateway import VoiceSession
from backend.voice.providers.openai import OpenAIProvider


def audio_event(item="a1", response="r1", samples=24000):
    return {"type": "response.output_audio.delta", "item_id": item, "response_id": response,
            "content_index": 0, "delta": base64.b64encode(b"\x00\x00" * samples).decode()}


class Wire:
    def __init__(self):
        self.incoming = asyncio.Queue()
        self.sent = asyncio.Queue()
        self.closed = False

    async def send(self, raw):
        await self.sent.put(json.loads(raw))

    async def close(self):
        self.closed = True

    def __aiter__(self):
        return self

    async def __anext__(self):
        event = await self.incoming.get()
        if event is None:
            raise StopAsyncIteration
        return json.dumps(event)


class Browser:
    def __init__(self):
        self.incoming = asyncio.Queue()
        self.sent = asyncio.Queue()
        self.closed = None

    async def receive(self):
        return await self.incoming.get()

    async def send_json(self, event):
        await self.sent.put(event)

    async def close(self, code=1000):
        self.closed = code

    async def send(self, event):
        await self.incoming.put({"type": "websocket.receive", "text": json.dumps(event)})


class SimulatedProvider(OpenAIProvider):
    def __init__(self):
        super().__init__()
        self.ws = Wire()

    async def __aenter__(self):
        return self


class VoiceTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.provider = SimulatedProvider()
        self.browser = Browser()
        self.session = VoiceSession(self.browser, self.provider)

    async def next_event(self, queue):
        return await asyncio.wait_for(queue.get(), 1)

    async def start(self):
        self.task = asyncio.create_task(self.session.run())
        self.addAsyncCleanup(self.cleanup)
        self.assertEqual((await self.next_event(self.browser.sent))["type"], "session.ready")

    async def cleanup(self):
        self.task.cancel()
        await asyncio.gather(self.task, return_exceptions=True)

    async def test_audio_transcripts_interrupt_and_stop(self):
        await self.start()
        pcm = base64.b64encode(b"\x10\x00" * 2400).decode()
        await self.browser.send({"type": "audio.append", "audio": pcm})
        self.assertEqual(await self.next_event(self.provider.ws.sent),
                         {"type": "input_audio_buffer.append", "audio": pcm})
        for event in [
            {"type": "input_audio_buffer.speech_started", "item_id": "u1"},
            {"type": "conversation.item.input_audio_transcription.delta", "item_id": "u1", "delta": "Hello"},
            {"type": "conversation.item.input_audio_transcription.completed", "item_id": "u1", "transcript": "Hello Alex."},
            {"type": "response.created", "response": {"id": "r1"}},
            audio_event(),
            {"type": "response.output_audio_transcript.delta", "item_id": "a1", "response_id": "r1", "delta": "I have a cough."},
            {"type": "input_audio_buffer.speech_started", "item_id": "u2"},
            audio_event(),  # In-flight cancelled audio must be dropped.
        ]:
            await self.provider.ws.incoming.put(event)
        events = [await self.next_event(self.browser.sent) for _ in range(10)]
        self.assertEqual(sum(e["type"] == "audio.delta" for e in events), 1)
        interrupt = [e for e in events if e["type"] == "playback.clear"][-1]
        await self.browser.send({"type": "playback.cleared", "interrupt_id": interrupt["interrupt_id"],
                                 "items": [{"item_id": "a1", "content_index": 0, "played_ms": 275}]})
        self.assertEqual(await self.next_event(self.provider.ws.sent), {
            "type": "conversation.item.truncate", "item_id": "a1", "content_index": 0, "audio_end_ms": 275,
        })
        await self.provider.ws.incoming.put({"type": "conversation.item.truncated", "item_id": "a1"})
        interrupted = await self.next_event(self.browser.sent)
        self.assertTrue(interrupted["interrupted"])
        self.assertEqual(self.session.transcripts["u1"]["text"], "Hello Alex.")
        self.assertTrue(self.session.transcripts["u1"]["final"])
        self.assertTrue(self.session.transcripts["a1"]["interrupted"])
        await self.browser.send({"type": "stop"})
        await asyncio.wait_for(self.task, 1)
        self.assertTrue(self.provider.ws.closed)
        self.assertEqual(self.browser.closed, 1000)

    async def test_disconnect_closes_upstream(self):
        await self.start()
        await self.browser.incoming.put({"type": "websocket.disconnect"})
        await asyncio.wait_for(self.task, 1)
        self.assertTrue(self.provider.ws.closed)

    async def test_upstream_close_closes_browser(self):
        await self.start()
        await self.provider.ws.incoming.put(None)
        await asyncio.wait_for(self.task, 1)
        self.assertEqual(self.browser.closed, 1000)

    async def test_stop_cancels_pending_handshake(self):
        entered = asyncio.Event()
        cancelled = asyncio.Event()

        class ConnectingProvider(SimulatedProvider):
            async def __aenter__(self):
                entered.set()
                try:
                    await asyncio.Event().wait()
                finally:
                    cancelled.set()

        self.session.provider = ConnectingProvider()
        self.task = asyncio.create_task(self.session.run())
        self.addAsyncCleanup(self.cleanup)
        await asyncio.wait_for(entered.wait(), 1)
        await self.browser.send({"type": "stop"})
        await asyncio.wait_for(self.task, 1)
        self.assertTrue(cancelled.is_set())

    async def test_invalid_pcm_closes_both_connections(self):
        await self.start()
        await self.browser.send({"type": "audio.append", "audio": "AQ=="})
        self.assertEqual((await self.next_event(self.browser.sent))["type"], "error")
        await asyncio.wait_for(self.task, 1)
        self.assertTrue(self.provider.ws.closed)
        self.assertEqual(self.browser.closed, 1011)

    async def test_error_is_sanitized(self):
        await self.start()
        await self.provider.ws.incoming.put({"type": "error", "error": {"message": "secret-prompt sk-secret"}})
        error = await self.next_event(self.browser.sent)
        self.assertNotIn("secret", json.dumps(error))
        await asyncio.wait_for(self.task, 1)
        self.assertTrue(self.provider.ws.closed)

    async def test_generated_but_unplayed_audio_can_be_truncated_after_response_done(self):
        self.provider.translate(audio_event())
        self.provider.translate({"type": "response.done", "response": {"id": "r1", "status": "completed"}})
        clear = self.provider.translate({"type": "input_audio_buffer.speech_started", "item_id": "u1"})[0]
        await self.provider.playback_cleared(clear["interrupt_id"], [{"item_id": "a1", "content_index": 0, "played_ms": 125}])
        self.assertEqual((await self.next_event(self.provider.ws.sent))["audio_end_ms"], 125)

    async def test_truncation_clamps_and_ignores_stale_acknowledgements(self):
        self.provider.translate(audio_event(samples=2400))
        clear = self.provider.translate({"type": "input_audio_buffer.speech_started", "item_id": "u1"})[0]
        report = [{"item_id": "a1", "content_index": 0, "played_ms": 900}]
        await self.provider.playback_cleared(clear["interrupt_id"], report)
        self.assertEqual((await self.next_event(self.provider.ws.sent))["audio_end_ms"], 100)
        await self.provider.playback_cleared(clear["interrupt_id"], report)
        self.assertTrue(self.provider.ws.sent.empty())

    async def test_transcripts_matched_by_item_id_not_arrival_order(self):
        for item_id in ["u2", "u1"]:
            self.provider.translate({"type": "conversation.item.input_audio_transcription.completed",
                                     "item_id": item_id, "transcript": item_id})
        self.assertEqual(self.provider.transcripts["u1"]["text"], "u1")
        self.assertEqual(self.provider.transcripts["u2"]["text"], "u2")

    async def test_ga_configuration(self):
        config = self.provider.configuration()["session"]
        self.assertEqual(config["type"], "realtime")
        self.assertEqual(config["output_modalities"], ["audio"])
        self.assertEqual(config["audio"]["input"]["format"], {"type": "audio/pcm", "rate": 24000})
        self.assertTrue(config["audio"]["input"]["turn_detection"]["interrupt_response"])

    async def test_ga_websocket_handshake_and_cleanup(self):
        wire = Wire()
        wire.recv = AsyncMock(side_effect=[
            json.dumps({"type": "session.created"}),
            json.dumps({"type": "session.updated"}),
        ])
        connector = AsyncMock(return_value=wire)
        module = SimpleNamespace(connect=connector)
        with patch.dict(sys.modules, {"websockets.asyncio.client": module}), patch.dict(os.environ, {
            "OPENAI_API_KEY": "test-key", "OPENAI_REALTIME_MODEL": "gpt-realtime-2.1",
        }):
            async with OpenAIProvider():
                config = await self.next_event(wire.sent)
                self.assertEqual(config["type"], "session.update")
                self.assertEqual(wire.recv.await_count, 2)
            self.assertTrue(wire.closed)
            args, kwargs = connector.call_args
            self.assertEqual(args[0], "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1")
            self.assertEqual(kwargs["additional_headers"], {"Authorization": "Bearer test-key"})

    async def test_rejected_session_configuration_closes_upstream(self):
        wire = Wire()
        wire.recv = AsyncMock(return_value=json.dumps({"type": "error"}))
        module = SimpleNamespace(connect=AsyncMock(return_value=wire))
        with patch.dict(sys.modules, {"websockets.asyncio.client": module}), patch.dict(os.environ, {"OPENAI_API_KEY": "test-key"}):
            with self.assertRaisesRegex(RuntimeError, "configuration rejected"):
                await OpenAIProvider().__aenter__()
        self.assertTrue(wire.closed)


if __name__ == "__main__":
    unittest.main()

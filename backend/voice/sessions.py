"""In-memory conversation state. No audio transport and no provider socket."""

import logging
import time
from dataclasses import dataclass, field
from uuid import uuid4

from backend.voice.emotion import EMOTIONS

logger = logging.getLogger(__name__)


@dataclass
class Session:
    provider: str
    configuration: dict
    id: str = field(default_factory=lambda: uuid4().hex)
    created_at: float = field(default_factory=time.monotonic)
    closed: bool = False
    transcripts: dict[str, dict] = field(default_factory=dict)
    emotion_events: dict[str, dict] = field(default_factory=dict)
    emotion: str | None = None
    emotion_sequence: int = 0
    consultation_id: str | None = None

    def record(self, events, close=False):
        if len(events) > 1000:
            raise ValueError("Too many transcript updates")
        # Validate the entire batch before changing session state.
        roles = {id: entry["role"] for id, entry in self.transcripts.items()}
        decisions = {id: entry["emotion"] for id, entry in self.emotion_events.items()}
        for event in events:
            if not isinstance(event, dict) or type(event.get("sequence")) is not int or event["sequence"] < 1:
                raise ValueError("Invalid session event")
            if event.get("type") == "emotion.updated":
                if (set(event) != {"type", "decision_id", "model", "emotion", "sequence"}
                    or not isinstance(event.get("decision_id"), str) or not 0 < len(event["decision_id"]) <= 200
                    or not isinstance(event.get("model"), str) or not 0 < len(event["model"]) <= 100
                    or event.get("emotion") not in EMOTIONS):
                    raise ValueError("Invalid emotion decision event")
                if event["decision_id"] in decisions and decisions[event["decision_id"]] != event["emotion"]:
                    raise ValueError("Emotion decision cannot change its result")
                decisions[event["decision_id"]] = event["emotion"]
                continue
            if (set(event) - {"type", "item_id", "role", "text", "final", "interrupted", "sequence"}
                or event.get("type") != "transcript"
                or not isinstance(event.get("item_id"), str) or not 0 < len(event["item_id"]) <= 200
                or event.get("role") not in ("user", "assistant")
                or not isinstance(event.get("text"), str) or len(event["text"]) > 100_000
                or type(event.get("final")) is not bool or type(event.get("interrupted")) is not bool):
                raise ValueError("Invalid transcript update")
            if event["item_id"] in roles and roles[event["item_id"]] != event["role"]:
                raise ValueError("Transcript role cannot change")
            roles[event["item_id"]] = event["role"]
        if len(roles) + len(decisions) > 1000:
            raise ValueError("Conversation is too long")
        if self.closed:
            if close:
                return
            raise ValueError("Session already closed")
        for event in events:
            if event["type"] == "emotion.updated":
                if event["decision_id"] in self.emotion_events:
                    continue
                self.emotion_events[event["decision_id"]] = event.copy()
                if event["sequence"] > self.emotion_sequence:
                    self.emotion = event["emotion"]
                    self.emotion_sequence = event["sequence"]
                logger.info("session=%s decision=%s model=%s emotion=%s", self.id, event["decision_id"], event["model"], event["emotion"])
                continue
            previous = self.transcripts.get(event["item_id"])
            if previous and event["sequence"] <= previous["sequence"]:
                continue
            self.transcripts[event["item_id"]] = event.copy()
            logger.info("session=%s role=%s item=%s final=%s text=%s",
                        self.id, event["role"], event["item_id"], event["final"], event["text"])
        if close:
            self.closed = True
            logger.info("session=%s closed transcript_items=%d", self.id, len(self.transcripts))


class SessionStore:
    def __init__(self, ttl=3600, capacity=128):
        self.sessions: dict[str, Session] = {}
        self.ttl = ttl
        self.capacity = capacity

    def prune(self):
        now = time.monotonic()
        for id, session in list(self.sessions.items()):
            if now - session.created_at > self.ttl:
                del self.sessions[id]

    def create(self, provider, configuration, consultation_id=None):
        self.prune()
        if len(self.sessions) >= self.capacity:
            closed = next((id for id, s in self.sessions.items() if s.closed), None)
            if closed is None:
                raise ValueError("Too many active sessions")
            del self.sessions[closed]
        session = Session(provider, configuration, consultation_id=consultation_id)
        self.sessions[session.id] = session
        return session

    def get(self, id):
        self.prune()
        return self.sessions[id]

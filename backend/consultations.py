"""Training sessions ("consultations") persisted as one JSON file each.

A consultation spans several voice connections (pause / continue later) and moves
through three states:

    in_conversation --finish--> diagnosis_pending --submit--> evaluation
"""

import json
import os
import re
import time
from pathlib import Path
from uuid import uuid4

from backend.voice.emotion import EMOTIONS

IN_CONVERSATION = "in_conversation"
DIAGNOSIS_PENDING = "diagnosis_pending"
EVALUATION = "evaluation"

_ID = re.compile(r"^[0-9a-f]{32}$")
_TRANSCRIPT_LIMIT = 2000


class ConsultationError(ValueError):
    """Request is invalid for the consultation's current state."""


class ConsultationStore:
    def __init__(self, directory):
        self.directory = Path(directory)

    def _path(self, id):
        if not _ID.match(id):
            raise KeyError(id)
        return self.directory / f"{id}.json"

    def _write(self, consultation):
        self.directory.mkdir(parents=True, exist_ok=True)
        consultation["updated_at"] = time.time()
        path = self._path(consultation["id"])
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(consultation, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(temporary, path)
        return consultation

    def get(self, id):
        path = self._path(id)
        if not path.is_file():
            raise KeyError(id)
        return json.loads(path.read_text(encoding="utf-8"))

    def list(self):
        if not self.directory.is_dir():
            return []
        items = []
        for path in self.directory.glob("*.json"):
            try:
                items.append(json.loads(path.read_text(encoding="utf-8")))
            except (OSError, ValueError):
                continue
        return sorted(items, key=lambda c: c["updated_at"], reverse=True)

    def create(self, title, doctor, persona):
        now = time.time()
        return self._write({
            "id": uuid4().hex, "title": title, "doctor": doctor,
            "persona_id": persona["id"], "persona_name": persona["name"],
            "status": IN_CONVERSATION, "created_at": now, "updated_at": now,
            "elapsed_seconds": 0, "transcript": [],
            "emotion": None, "emotion_events": [],
            "diagnosis": "", "next_steps": "", "submitted_at": None,
        })

    def require(self, consultation, status, action):
        if consultation["status"] != status:
            raise ConsultationError(f"Cannot {action} a consultation in state {consultation['status']}")

    def update(self, id, elapsed_seconds=None, diagnosis=None, next_steps=None):
        consultation = self.get(id)
        if elapsed_seconds is not None:
            self.require(consultation, IN_CONVERSATION, "update the time of")
            consultation["elapsed_seconds"] = max(consultation["elapsed_seconds"], elapsed_seconds)
        if diagnosis is not None or next_steps is not None:
            self.require(consultation, DIAGNOSIS_PENDING, "edit the diagnosis of")
            if diagnosis is not None:
                consultation["diagnosis"] = diagnosis
            if next_steps is not None:
                consultation["next_steps"] = next_steps
        return self._write(consultation)

    def finish(self, id):
        consultation = self.get(id)
        self.require(consultation, IN_CONVERSATION, "finish")
        consultation["status"] = DIAGNOSIS_PENDING
        return self._write(consultation)

    def submit(self, id, diagnosis, next_steps):
        consultation = self.get(id)
        self.require(consultation, DIAGNOSIS_PENDING, "submit")
        if not diagnosis.strip():
            raise ConsultationError("Please enter a diagnosis before submitting")
        consultation.update(diagnosis=diagnosis, next_steps=next_steps, status=EVALUATION, submitted_at=time.time())
        return self._write(consultation)

    def merge_transcript(self, id, voice_session_id, entries, emotion_events=()):
        """Upsert transcript snapshots of one voice connection; IDs are scoped per connection."""
        consultation = self.get(id)
        if consultation["status"] != IN_CONVERSATION:
            return consultation
        transcript = consultation["transcript"]
        index = {entry["key"]: position for position, entry in enumerate(transcript)}
        for entry in entries:
            key = f"{voice_session_id}:{entry['item_id']}"
            value = {"key": key, "role": entry["role"], "text": entry["text"],
                     "final": entry["final"], "interrupted": entry["interrupted"]}
            if key in index:
                transcript[index[key]] = value
            elif len(transcript) < _TRANSCRIPT_LIMIT:
                index[key] = len(transcript)
                transcript.append(value)
        # Persist decisions alongside speech so pausing/resuming preserves the patient's state.
        emotions = consultation.setdefault("emotion_events", [])
        known = {event["key"] for event in emotions}
        for event in sorted(emotion_events, key=lambda event: event["sequence"]):
            key = f"{voice_session_id}:{event['decision_id']}"
            if key in known or event["emotion"] not in EMOTIONS or len(emotions) >= _TRANSCRIPT_LIMIT:
                continue
            emotions.append({**event, "key": key})
            known.add(key)
            consultation["emotion"] = event["emotion"]
        return self._write(consultation)


def summary(consultation):
    return {key: consultation[key] for key in (
        "id", "title", "doctor", "persona_id", "persona_name", "status",
        "created_at", "updated_at", "elapsed_seconds", "submitted_at")}

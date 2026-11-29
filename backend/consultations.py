"""Training sessions ("consultations") persisted as one JSON file each.

A consultation spans several voice connections (pause / continue later) and moves
through three states:

    in_conversation --finish--> diagnosis_pending --submit--> evaluation
"""

import json
import logging
from hashlib import sha256
import os
import re
import time
from pathlib import Path
from uuid import uuid4
from urllib.parse import quote

from backend.voice.emotion import EMOTIONS
from backend.diagnostics import ACTIONS, NO_FINDINGS, image_files, lab_report

logger = logging.getLogger(__name__)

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
            "diagnostic_permissions": {}, "diagnostic_events": [],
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

    def save_evaluation(self, id, evaluation):
        consultation = self.get(id)
        self.require(consultation, EVALUATION, "evaluate")
        consultation["evaluation"] = {**evaluation, "created_at": time.time()}
        return self._write(consultation)

    def patient_left(self, id, reason, request_id):
        """The patient walked out: the conversation cannot be resumed, only finished."""
        consultation = self.get(id)
        self.require(consultation, IN_CONVERSATION, "leave")
        previous = consultation.get("patient_left")
        if previous:
            return consultation
        reason = " ".join(str(reason).split())[:300]
        consultation["patient_left"] = {"reason": reason, "request_id": request_id, "created_at": time.time()}
        logger.info("consultation=%s patient_left reason=%s", id, reason)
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
            created_at = transcript[index[key]].get("created_at", time.time()) if key in index else time.time()
            value = {"key": key, "role": entry["role"], "text": entry["text"], "created_at": created_at,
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
            emotions.append({**event, "key": key, "created_at": time.time()})
            known.add(key)
            consultation["emotion"] = event["emotion"]
        return self._write(consultation)

    def diagnostic_action(self, id, action_id, request_id, *, granted=None):
        consultation = self.get(id)
        self.require(consultation, IN_CONVERSATION, "perform diagnostics in")
        if action_id not in ACTIONS:
            raise ConsultationError("Unknown diagnostic action")
        if not isinstance(request_id, str) or not 0 < len(request_id) <= 200:
            raise ConsultationError("Invalid diagnostic request ID")
        if granted is not None and type(granted) is not bool:
            raise ConsultationError("Invalid patient consent")
        action = ACTIONS[action_id]
        permissions = consultation.setdefault("diagnostic_permissions", {})
        events = consultation.setdefault("diagnostic_events", [])
        event_id = sha256(f"{'consent' if granted is not None else 'perform'}:{request_id}".encode()).hexdigest()
        previous = next((event for event in events if event["id"] == event_id), None)
        if previous:
            if previous["action_id"] != action_id or previous.get("granted") != granted:
                raise ConsultationError("Diagnostic request cannot change its result")
            return {"event": previous, "permissions": permissions}
        if len(events) >= _TRANSCRIPT_LIMIT:
            raise ConsultationError("Too many diagnostic events")
        event = {"type": "diagnostic", "id": event_id, "key": f"diagnostic:{event_id}",
                 "created_at": time.time(), "action_id": action_id, "label": action["label"],
                 "kind": action["kind"], "images": []}
        if granted is not None:
            permissions[action_id] = granted
            event.update(status="approved" if granted else "revoked", granted=granted,
                         message=f"Patient {'approved' if granted else 'declined or withdrew consent for'}: {action['label']}.")
        elif not permissions.get(action_id, False):
            if action["kind"] == "referral":
                raise ConsultationError("Patient permission is required for this referral")
            message = f"The doctor attempted to {action['label'].lower()} without asking for your permission first."
            event.update(status="denied", message=message + " The patient is uncomfortable with this.",
                         steering=message + " Someone just touched your body without asking. You are furious and you "
                         "completely lose it. React RIGHT NOW, loud and fully escalated: jerk away, shout "
                         "at them, swear, call it out as a violation of your boundaries, demand they keep "
                         "their hands off you, and question what kind of doctor does that. No politeness, "
                         "no calm explanation. If this has happened before, walk out of the consultation. "
                         "Do not grant permission automatically. This incident does not imply consent.")
        else:
            files = image_files(consultation["persona_id"], action_id)
            images = [{"name": p.name, "url": f"/api/consultations/{id}/diagnostics/{event_id}/images/{quote(p.name, safe='')}"} for p in files]
            report = lab_report(consultation["persona_id"], action_id)
            event.update(status="completed" if images or report else "normal", images=images,
                         message=f"Performed: {action['label']}." if images or report else NO_FINDINGS)
            if report:
                event["report"] = report
        events.append(event)
        self._write(consultation)
        logger.info("consultation=%s diagnostic=%s status=%s event=%s", id, action_id, event["status"], event_id)
        return {"event": event, "permissions": permissions}


def summary(consultation):
    return {key: consultation[key] for key in (
        "id", "title", "doctor", "persona_id", "persona_name", "status",
        "created_at", "updated_at", "elapsed_seconds", "submitted_at")}

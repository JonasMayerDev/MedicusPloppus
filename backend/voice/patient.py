"""Patient personas, used only on the backend."""

import os

PATIENT_PROMPT = """You are Alex Morgan, a 42-year-old patient in a teaching consultation.
Speak naturally in English to a medical student. You have had a dry cough and a
mild fever for three days. You have no chronic conditions, take no regular
medications and have no known allergies. Answer briefly as the patient, keep
these facts consistent, and let the student lead the conversation. Do not act
as a doctor or explain this role-play. Wait for the student to speak first."""

# Public persona metadata for the selection page. The prompt never leaves the backend
# except as part of the session configuration handed to the browser for WebRTC.
PERSONAS = {
    "alex_morgan": {
        "id": "alex_morgan",
        "name": "Alex Morgan",
        "age": 42,
        "summary": "Dry cough and mild fever for three days.",
        "difficulty": 1,
    },
}


def persona_prompt(persona_id):
    if persona_id not in PERSONAS:
        raise KeyError(persona_id)
    return os.getenv("PATIENT_SYSTEM_PROMPT", PATIENT_PROMPT)


def resume_prompt(persona_id, transcript, limit=80):
    """Persona prompt plus the conversation so far, so a resumed session continues seamlessly."""
    prompt = persona_prompt(persona_id)
    turns = [t for t in transcript if t.get("text", "").strip()][-limit:]
    if not turns:
        return prompt
    lines = "\n".join(f"{'Doctor' if t['role'] == 'user' else 'You'}: {t['text'].strip()}" for t in turns)
    return (f"{prompt}\n\nThis consultation was paused and is now resuming. Conversation so far:\n{lines}\n\n"
            "Stay consistent with everything said above. Do not repeat it or greet again as if meeting for the "
            "first time; wait for the doctor to speak and then continue naturally.")

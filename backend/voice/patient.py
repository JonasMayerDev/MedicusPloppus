"""Patient personas, loaded from one Markdown prompt file per persona.

Every ``backend/patient/prompt_patient_<n>_<slug>.md`` is a selectable persona; ``<n>``
orders the selection page and ``<slug>`` (e.g. ``mia-wagner``) is the persona id. The
whole file is the system prompt. An optional front matter block at the very top sets
the public card metadata (it is stripped from the prompt):

    ---
    name: Mia Wagner
    age: 27
    summary: Juckende, gerötete Armbeugen seit drei Wochen.
    difficulty: 2
    gender: female
    ---

``gender`` (``female``/``male``, also ``weiblich``/``männlich``) selects a matching voice.

Without front matter the name comes from the slug, the age from "<n> Jahre alt" and
the summary from the heading's parenthesis. Files are re-read on every call, so new
personas appear without a backend restart.
"""

import re
from pathlib import Path

PROMPT_DIR = Path(__file__).resolve().parent.parent / "patient"

_FILE = re.compile(r"^prompt_patient_(\d+)_([a-z0-9][a-z0-9-]*)$")
_FRONT_MATTER = re.compile(r"\A---\s*\n(.*?)\n---\s*\n", re.S)
_AGE = re.compile(r"(\d{1,3}) Jahre alt")
_HEADING_NOTE = re.compile(r"^#\s.*\(([^)]+)\)\s*$", re.M)
_GENDERS = {"female": "female", "weiblich": "female", "w": "female", "f": "female",
            "male": "male", "männlich": "male", "maennlich": "male", "m": "male"}
_GENDERS = {"female": "female", "weiblich": "female", "w": "female", "f": "female",
            "male": "male", "männlich": "male", "maennlich": "male", "m": "male"}


def _parse(path):
    match = _FILE.match(path.stem)
    if not match:
        return None
    order, slug = int(match.group(1)), match.group(2)
    text = path.read_text(encoding="utf-8-sig")
    meta = {}
    front = _FRONT_MATTER.match(text)
    if front:
        text = text[front.end():]
        for line in front.group(1).splitlines():
            key, sep, value = line.partition(":")
            if sep:
                meta[key.strip().lower()] = value.strip()
    prompt = text.strip()
    if not prompt:
        return None
    age = meta.get("age") or (_AGE.search(prompt) or [None, 0])[1]
    note = _HEADING_NOTE.search(prompt)
    try:
        difficulty = min(5, max(1, int(meta.get("difficulty", 1))))
    except ValueError:
        difficulty = 1
    persona = {
        "id": slug,
        "name": meta.get("name") or " ".join(part.capitalize() for part in slug.split("-")),
        "age": int(age) if str(age).isdigit() else 0,
        "summary": meta.get("summary") or (note.group(1) if note else ""),
        "difficulty": difficulty,
        "gender": _GENDERS.get(meta.get("gender", "").strip().lower()),
    }
    return order, persona, prompt


def _load():
    if not PROMPT_DIR.is_dir():
        return {}
    entries = [entry for path in PROMPT_DIR.glob("prompt_patient_*.md") if (entry := _parse(path))]
    entries.sort(key=lambda entry: (entry[0], entry[1]["id"]))
    return {persona["id"]: (persona, prompt) for _, persona, prompt in entries}


def personas():
    """Public persona metadata for the selection page, in file order."""
    return [persona for persona, _ in _load().values()]


def persona(persona_id):
    """Public metadata of one persona, or None."""
    entry = _load().get(persona_id)
    return entry[0] if entry else None


def persona_prompt(persona_id):
    return _load()[persona_id][1]


def default_persona():
    """Metadata of the first persona (used for voice sessions without a consultation), or None."""
    loaded = _load()
    return next(iter(loaded.values()))[0] if loaded else None


def default_prompt():
    """Prompt of the first persona, for voice sessions started without a consultation."""
    loaded = _load()
    if not loaded:
        raise RuntimeError(f"No patient prompts found in {PROMPT_DIR}")
    return next(iter(loaded.values()))[1]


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

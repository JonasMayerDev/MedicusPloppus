"""Public patient portraits and shared image-folder lookup."""

import os
import hashlib
import json
from functools import lru_cache
from pathlib import Path

from backend.voice.emotion import EMOTIONS

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"}
APPEARANCE_FOLDERS = {
    "body": ("appearance", "body"),
    "face": ("appearance", "face", "default"),
    **{emotion: ("appearance", "face", emotion) for emotion in EMOTIONS},
}


def patient_folder(persona_id, *parts):
    """The patient's asset directory for these parts, or None if it is missing or unsafe."""
    if not persona_id or any(not part or part in (".", "..") or Path(part).name != part
                             for part in (persona_id, *parts)):
        return None
    root = Path(os.getenv("PATIENT_ASSETS_DIR", Path(__file__).with_name("patient_assets"))).resolve()
    folder = root
    for part in (persona_id, *parts):
        folder /= part
        if folder.is_symlink():
            return None
    folder = folder.resolve()
    if not folder.is_relative_to(root) or not folder.is_dir():
        return None
    return folder


def patient_images(persona_id, *parts):
    folder = patient_folder(persona_id, *parts)
    if folder is None:
        return []
    return sorted((p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS
                   and p.resolve().is_relative_to(folder)), key=lambda p: p.name.casefold())


def appearance_image(persona_id, view):
    if view not in APPEARANCE_FOLDERS:
        return None
    return next(iter(patient_images(persona_id, *APPEARANCE_FOLDERS[view])), None)


@lru_cache(maxsize=64)
def _verified_morph(image, image_stamp, sidecar, sidecar_stamp):
    """Stat keys invalidate the cache when either the image or annotations change."""
    try:
        data = json.loads(sidecar.read_text())
        if (data.get("version") == 1 and data.get("image") == image.name
                and data.get("sha256") == hashlib.sha256(image.read_bytes()).hexdigest()):
            return sidecar
    except (OSError, ValueError, AttributeError):
        pass
    return None


def appearance_morph(persona_id, view):
    image = appearance_image(persona_id, view)
    if image is None or view == "body":
        return None
    return _image_morph(image)


def _image_morph(image):
    sidecar = image.with_suffix(image.suffix + ".morph.json")
    if sidecar.is_symlink() or not sidecar.is_file():
        return None
    try:
        return _verified_morph(image, (image.stat().st_mtime_ns, image.stat().st_size),
                               sidecar, (sidecar.stat().st_mtime_ns, sidecar.stat().st_size))
    except OSError:
        return None


def speech_image(persona_id, emotion, state):
    if emotion not in (*EMOTIONS, "face") or state != "open":
        return None
    folder = "default" if emotion == "face" else emotion
    return next((p for p in patient_images(persona_id, "appearance", "face", folder, "mouth")
                 if p.stem == state), None)


def speech_morph(persona_id, emotion, state):
    image = speech_image(persona_id, emotion, state)
    return _image_morph(image) if image else None


def patient_appearance(persona_id):
    def url(view):
        image = appearance_image(persona_id, view)
        return f"/api/personas/{persona_id}/appearance/{view}?v={image.stat().st_mtime_ns}" if image else None
    appearance = {"body": url("body"), "face": url("face"),
                  "emotions": {emotion: url(emotion) for emotion in EMOTIONS}}
    morphs = {}
    for view in ("face", *EMOTIONS):
        sidecar = appearance_morph(persona_id, view)
        if sidecar:
            morphs[view] = f"/api/personas/{persona_id}/appearance/{view}/morph?v={sidecar.stat().st_mtime_ns}"
    if morphs:
        appearance["morphs"] = morphs
    speech = {}
    for emotion in ("face", *EMOTIONS):
        image = speech_image(persona_id, emotion, "open")
        metadata = speech_morph(persona_id, emotion, "open") if image else None
        if image and metadata and emotion in morphs:
            prefix = f"/api/personas/{persona_id}/appearance/{emotion}/mouth/open"
            speech[emotion] = {"image": f"{prefix}?v={image.stat().st_mtime_ns}",
                               "morph": f"{prefix}/morph?v={metadata.stat().st_mtime_ns}"}
    if speech:
        appearance["speech"] = speech
    # An uncalibrated neutral placeholder must not disable the working default
    # portrait's animation. Alias the whole pair so image, mesh and mouth match.
    if "neutral" not in morphs and "face" in morphs:
        appearance["emotions"]["neutral"] = appearance["face"]
        morphs["neutral"] = morphs["face"]
        if "face" in speech:
            speech["neutral"] = speech["face"]
    return appearance

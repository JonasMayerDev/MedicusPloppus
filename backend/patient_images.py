"""Public patient portraits and shared image-folder lookup."""

import os
from pathlib import Path

from backend.voice.emotion import EMOTIONS

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"}
APPEARANCE_FOLDERS = {
    "body": ("appearance", "body"),
    "face": ("appearance", "face", "default"),
    **{emotion: ("appearance", "face", emotion) for emotion in EMOTIONS},
}


def patient_images(persona_id, *parts):
    if not persona_id or any(not part or part in (".", "..") or Path(part).name != part
                             for part in (persona_id, *parts)):
        return []
    root = Path(os.getenv("PATIENT_ASSETS_DIR", Path(__file__).with_name("patient_assets"))).resolve()
    folder = root
    for part in (persona_id, *parts):
        folder /= part
        if folder.is_symlink():
            return []
    folder = folder.resolve()
    if not folder.is_relative_to(root) or not folder.is_dir():
        return []
    return sorted((p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS
                   and p.resolve().is_relative_to(folder)), key=lambda p: p.name.casefold())


def appearance_image(persona_id, view):
    if view not in APPEARANCE_FOLDERS:
        return None
    return next(iter(patient_images(persona_id, *APPEARANCE_FOLDERS[view])), None)


def patient_appearance(persona_id):
    def url(view):
        image = appearance_image(persona_id, view)
        return f"/api/personas/{persona_id}/appearance/{view}?v={image.stat().st_mtime_ns}" if image else None
    return {"body": url("body"), "face": url("face"),
            "emotions": {emotion: url(emotion) for emotion in EMOTIONS}}

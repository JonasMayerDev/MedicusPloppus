import os

from backend.voice.providers.gpt_live import GPTLiveProvider
from backend.voice.providers.openai import OpenAIProvider


def create_provider():
    name = os.getenv("VOICE_PROVIDER", "gpt_live").strip().lower()
    if name == "openai_realtime":
        return OpenAIProvider()
    if name == "gpt_live":
        return GPTLiveProvider()
    raise ValueError("VOICE_PROVIDER must be openai_realtime or gpt_live")

"""Voice choice per provider and patient gender.

GPT Live voices are listed in the OpenAI live-conversations guide; ``gleam`` (feminine) and
``meridian`` (masculine) are North American English voices, matching the English personas. Realtime
uses ``marin`` (feminine) and ``cedar`` (masculine). Every value can be overridden via env.
"""

import os

_DEFAULTS = {
    "gpt_live": {"female": ("OPENAI_LIVE_VOICE_FEMALE", "gleam"), "male": ("OPENAI_LIVE_VOICE_MALE", "meridian"),
                 None: ("OPENAI_LIVE_VOICE", "gleam")},
    "openai_realtime": {"female": ("OPENAI_VOICE_FEMALE", "marin"), "male": ("OPENAI_VOICE_MALE", "cedar"),
                        None: ("OPENAI_VOICE", "marin")},
}


def voice_for(provider, gender=None):
    """Voice for a persona's gender; personas without a gender use the provider's general voice."""
    options = _DEFAULTS[provider]
    env, default = options.get(gender, options[None])
    return os.getenv(env, "").strip() or default

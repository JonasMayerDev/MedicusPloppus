"""The patient may walk out of the consultation when provoked too much."""

LEAVE_TOOL_NAME = "leave_consultation"


def leave_tool(*, strict=True):
    tool = {
        "type": "function", "name": LEAVE_TOOL_NAME,
        "description": "The patient walks out and ends the consultation for good. Only for a patient who has been "
                       "provoked far beyond what they tolerate. Cannot be undone.",
        "parameters": {
            "type": "object", "properties": {
                "reason": {"type": "string", "description": "One short sentence: why the patient leaves."},
            }, "required": ["reason"], "additionalProperties": False,
        },
    }
    if strict:
        tool["strict"] = True
    return tool


LEAVE_INSTRUCTIONS = """Leaving the consultation:
If the doctor angers or offends you so much that THIS patient would really walk out
(the persona prompt describes your limits), you may end the consultation for good.
Do not threaten it lightly and do not leave over a single clumsy question. When you
leave, say exactly one short, angry farewell in your own words and call
leave_consultation with a short reason. After that farewell you say nothing more;
the doctor can no longer talk to you."""

LIVE_LEAVE_POLICY = """
If you decide to walk out of the consultation, delegate that decision to the backend
so it can call leave_consultation. Do not say your farewell before delegating; speak
the one short angry farewell the backend returns and then nothing more. Never mention
tool names to the doctor.
"""

LIVE_LEAVE_REASONING = """When the patient walks out, call leave_consultation and return only the
patient's one short angry farewell sentence for them to say."""

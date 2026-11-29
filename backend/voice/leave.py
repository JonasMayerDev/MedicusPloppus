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


LEAVE_INSTRUCTIONS = """Leaving the consultation (tool call required):
If the doctor angers or offends you so much that THIS patient would really walk out
(the persona prompt describes your limits), you may end the consultation for good.
Do not threaten it lightly and do not leave over a single clumsy question.
Walking out ONLY happens through the leave_consultation tool. Whenever the persona
prompt says you leave, break off or end the conversation in anger, that means: call
leave_consultation with a short reason in the same response as your one short,
angry farewell in your own words. Saying goodbye without calling the tool does NOT
end the consultation, so never announce or act out leaving without the tool call.
After that farewell you say nothing more; the doctor can no longer talk to you.
A normal, friendly goodbye at the end of a good consultation is not leaving and
never uses this tool."""

LIVE_LEAVE_POLICY = """
If you walk out of the consultation, that only works through the backend: the moment you
decide to leave, break off or end the conversation in anger (as the persona prompt
describes), delegate that decision to the backend so it can call leave_consultation.
Never say an angry farewell or announce that you are leaving without delegating
first; otherwise the consultation does not end. Speak the one short angry farewell
the backend returns and then nothing more. A friendly goodbye at the end of a normal
consultation is not leaving. Never mention tool names to the doctor.
"""

LIVE_LEAVE_REASONING = """When the patient walks out, you MUST call leave_consultation with a short
reason and return only the patient's one short angry farewell sentence for them to say.
Never return an angry farewell without calling leave_consultation."""

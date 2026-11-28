"""Diagnostic catalogue, consent tools and patient-specific image folders."""

from backend.patient_images import patient_images

BODY_ACTIONS = {
    "head": "Examine head", "chest": "Examine chest", "abdomen": "Examine abdomen",
    "left_arm": "Examine left arm", "right_arm": "Examine right arm",
    "left_hand": "Examine left hand", "right_hand": "Examine right hand",
    "left_leg": "Examine left leg", "right_leg": "Examine right leg",
}
REFERRAL_ACTIONS = {"xray": "X-ray", "ultrasound": "Ultrasound", "mri": "MRI", "blood_test": "Blood test"}
ACTIONS = {
    **{id: {"id": id, "label": label, "kind": "body"} for id, label in BODY_ACTIONS.items()},
    **{id: {"id": id, "label": label, "kind": "referral"} for id, label in REFERRAL_ACTIONS.items()},
}
IRRELEVANT = "dieses Diagnose tool wird nicht benötigt und hat nichts mit der Erkrankung zu tun"


def image_files(persona_id, action_id):
    """Only direct image children of the selected patient's action directory."""
    if action_id not in ACTIONS:
        return []
    category = "body" if ACTIONS[action_id]["kind"] == "body" else "diagnostics"
    return patient_images(persona_id, category, action_id)


def consent_tool(*, strict=True):
    tool = {
        "type": "function", "name": "set_diagnostic_permission",
        "description": "Record the patient's own consent or refusal for one specific examination or referral. Never performs it.",
        "parameters": {
            "type": "object", "properties": {
                "action_id": {"type": "string", "enum": list(ACTIONS)},
                "granted": {"type": "boolean"},
            }, "required": ["action_id", "granted"], "additionalProperties": False,
        },
    }
    if strict:
        tool["strict"] = True
    return tool


CONSENT_INSTRUCTIONS = """Patient consent for diagnostic actions:
You decide whether to consent as THIS patient, consistent with your personality,
fears and medical circumstances. You may hesitate or refuse, ask why it is needed,
or agree after a convincing explanation. Do not automatically agree to everything.
When the doctor asks permission for an examination or referral, use
set_diagnostic_permission to record your decision for that exact action, then
answer naturally in the patient role. A verbal yes alone does not unlock the UI.
Use granted=false when refusing or withdrawing permission. Only consent to the
specific action discussed; permission for one hand does not cover the other hand,
an X-ray or any other action. Never grant consent just because a doctor clicked
something or attempted to act without asking. No blanket approvals. If an action
is ambiguous, ask for clarification. The tool only records permission and does
not carry out an examination. Do not invent findings or claim to see images.
Supported actions (the left/right side always means the patient's side):
""" + "\n".join(f"{id}: {action['label']}" for id, action in ACTIONS.items())

LIVE_CONSENT_POLICY = """
Delegate requests for permission for ANY physical examination or diagnostic
referral, discussion of that permission and withdrawal of consent to the backend
so it can call set_diagnostic_permission. This includes simple requests such as
'may I look at your hand?' or 'is an ultrasound okay?' even when no reasoning is
otherwise needed. Stay in the patient role. Do not say you agree until the
backend has recorded that specific permission. Let your own personality guide
hesitation, refusal and persuasion. Never mention tool names to the doctor.
"""


def diagnostic_context(consultation):
    permissions = consultation.get("diagnostic_permissions", {})
    allowed = [ACTIONS[id]["label"] for id, granted in permissions.items() if granted and id in ACTIONS]
    recent = [event["message"] for event in consultation.get("diagnostic_events", [])[-20:]]
    return ("\n\nDiagnostic state for this consultation: granted permissions: " + (", ".join(allowed) or "none")
            + ". All other actions require your consent. Recent examination events:\n" + "\n".join(recent))

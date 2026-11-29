"""Diagnostic catalogue, consent tools and patient-specific image folders."""

import json
import logging

from backend.patient_images import patient_folder, patient_images

logger = logging.getLogger(__name__)

BODY_ACTIONS = {
    "head": "Examine head", "chest": "Examine chest", "abdomen": "Examine abdomen",
    "left_arm": "Examine left arm", "right_arm": "Examine right arm",
    "left_hand": "Examine left hand", "right_hand": "Examine right hand",
    "left_leg": "Examine left leg", "right_leg": "Examine right leg",
}
REFERRAL_ACTIONS = {"xray": "X-ray", "ultrasound": "Ultrasound", "mri": "MRI",
                    "blood_count_small": "Small blood count", "blood_count_full": "Full blood count"}
ACTIONS = {
    **{id: {"id": id, "label": label, "kind": "body"} for id, label in BODY_ACTIONS.items()},
    **{id: {"id": id, "label": label, "kind": "referral"} for id, label in REFERRAL_ACTIONS.items()},
}
NO_FINDINGS = "No abnormal findings"


def image_files(persona_id, action_id):
    """Only direct image children of the selected patient's action directory."""
    if action_id not in ACTIONS:
        return []
    category = "body" if ACTIONS[action_id]["kind"] == "body" else "diagnostics"
    return patient_images(persona_id, category, action_id)


REPORT_FILE = "report.json"


def lab_report(persona_id, action_id):
    """A structured lab report from the patient's referral directory (report.json), or None."""
    if action_id not in ACTIONS or ACTIONS[action_id]["kind"] != "referral":
        return None
    folder = patient_folder(persona_id, "diagnostics", action_id)
    path = folder / REPORT_FILE if folder else None
    if path is None or not path.is_file() or path.is_symlink():
        return None
    try:
        report = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        logger.warning("Unreadable lab report %s", path)
        return None
    sections = report.get("sections") if isinstance(report, dict) else None
    if not isinstance(sections, list) or not all(
            isinstance(section, dict) and isinstance(section.get("rows"), list) for section in sections):
        logger.warning("Invalid lab report %s", path)
        return None
    return report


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
fears and medical circumstances. The same rules apply to body examinations and to
tests such as blood counts, ultrasound, X-ray or MRI. Only agree to things that make
sense to you as this patient given what you came for. If it fits your complaints,
you usually agree, sometimes after a short question. If it only loosely fits, you are
unsure: ask why it is needed and agree only after a convincing explanation. If it
does not fit at all, refuse, and do not give in just because the doctor repeats or
pushes. Your current mood matters: when you feel well looked after you agree more
easily; when you are annoyed, hurt, scared or distrustful you are more hesitant or
say no. Do not automatically agree to everything.
A normal question is enough to ask for consent, such as 'may I look at your arm?' or
'can I examine your hand?'. The doctor never has to ask again or use special words.
ANY agreement from you is consent: yes, okay, sure, go ahead, fine, or a reluctant
'I am not really comfortable, but if it is necessary'. Whenever you agree, call
set_diagnostic_permission with granted=true for that action in the same response as
your answer, without waiting for further confirmation. Whenever you refuse, call it
with granted=false. A spoken yes without the tool call does not unlock the examination.
You may also take back a permission you gave earlier whenever you no longer feel
comfortable, for example because it hurts, the doctor is rough or rude, or you simply
changed your mind. Then say so and call set_diagnostic_permission with granted=false
for every action you withdraw.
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
otherwise needed, and it includes your own reluctant agreement such as 'okay, if
it has to be'. Any agreement counts as consent; the doctor never has to ask twice.
Also delegate when you want to take back a permission because you no longer feel
comfortable, so the backend can record granted=false.
Stay in the patient role. Do not say you agree until the backend has recorded that
specific permission. Let your own personality guide
hesitation, refusal and persuasion. Never mention tool names to the doctor.
"""


def diagnostic_context(consultation):
    permissions = consultation.get("diagnostic_permissions", {})
    allowed = [ACTIONS[id]["label"] for id, granted in permissions.items() if granted and id in ACTIONS]
    recent = [event["message"] for event in consultation.get("diagnostic_events", [])[-20:]]
    return ("\n\nDiagnostic state for this consultation: granted permissions: " + (", ".join(allowed) or "none")
            + ". All other actions require your consent. Recent examination events:\n" + "\n".join(recent))

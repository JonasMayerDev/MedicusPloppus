import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Response
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from backend.consultations import IN_CONVERSATION, ConsultationError, ConsultationStore, summary
from backend.voice.patient import persona as find_persona, personas as list_personas, resume_prompt
from backend.voice.providers.factory import create_provider
from backend.voice.emotion import decision_configuration
from backend.voice.sessions import SessionStore
from backend.diagnostics import ACTIONS, diagnostic_context, image_files
from backend.evaluation import evaluation_plan, load_rubric, score as score_evaluation
from backend.patient_images import appearance_image, appearance_morph, patient_appearance, speech_image, speech_morph

load_dotenv(Path(__file__).with_name(".env"))
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
app = FastAPI(title="Virtual patient sessions")
store = SessionStore()
consultations = ConsultationStore(Path(os.getenv("DATA_DIR") or Path(__file__).with_name("data")) / "consultations")


class CreateSession(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consultation_id: str | None = Field(default=None, max_length=64)


class SessionBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    events: list[dict] = Field(default_factory=list, max_length=1000)
    close: bool = False


class CreateConsultation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    persona_id: str = Field(max_length=100)
    title: str = Field(default="", max_length=120)
    doctor: str = Field(default="", max_length=120)


class UpdateConsultation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    elapsed_seconds: int | None = Field(default=None, ge=0, le=86_400)
    diagnosis: str | None = Field(default=None, max_length=10_000)
    next_steps: str | None = Field(default=None, max_length=10_000)


class SubmitDiagnosis(BaseModel):
    model_config = ConfigDict(extra="forbid")
    diagnosis: str = Field(max_length=10_000)
    next_steps: str = Field(default="", max_length=10_000)


class SaveEvaluation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    assessment: dict


class DiagnosticPermission(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action_id: str = Field(min_length=1, max_length=100)
    call_id: str = Field(min_length=1, max_length=100)
    granted: StrictBool


class PatientLeft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    call_id: str = Field(min_length=1, max_length=100)
    reason: str = Field(default="", max_length=1000)


class PerformDiagnostic(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action_id: str = Field(min_length=1, max_length=100)
    request_id: str = Field(min_length=1, max_length=100)


def session_or_404(id):
    try:
        return store.get(id)
    except KeyError:
        raise HTTPException(404, "Unknown or expired session") from None


def consultation_call(action, *args, **kwargs):
    try:
        return action(*args, **kwargs)
    except KeyError:
        raise HTTPException(404, "Unknown session") from None
    except ConsultationError as exc:
        raise HTTPException(409, str(exc)) from None


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/api/personas")
async def personas(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return [{**persona, "appearance": patient_appearance(persona["id"])} for persona in list_personas()]


@app.get("/api/personas/{id}/appearance/{view}")
async def patient_portrait(id: str, view: str):
    if find_persona(id) is None:
        raise HTTPException(404, "Unknown patient")
    image = appearance_image(id, view)
    if image is None:
        raise HTTPException(404, "No patient portrait configured")
    return FileResponse(image, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@app.get("/api/personas/{id}/appearance/{view}/morph")
async def patient_portrait_morph(id: str, view: str):
    if find_persona(id) is None:
        raise HTTPException(404, "Unknown patient")
    metadata = appearance_morph(id, view)
    if metadata is None:
        raise HTTPException(404, "No matching portrait morph metadata")
    return FileResponse(metadata, media_type="application/json",
                        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@app.get("/api/personas/{id}/appearance/{emotion}/mouth/{state}")
async def patient_speech_image(id: str, emotion: str, state: str):
    if find_persona(id) is None:
        raise HTTPException(404, "Unknown patient")
    image = speech_image(id, emotion, state)
    if image is None:
        raise HTTPException(404, "No speech portrait configured")
    return FileResponse(image, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@app.get("/api/personas/{id}/appearance/{emotion}/mouth/{state}/morph")
async def patient_speech_morph(id: str, emotion: str, state: str):
    if find_persona(id) is None:
        raise HTTPException(404, "Unknown patient")
    metadata = speech_morph(id, emotion, state)
    if metadata is None:
        raise HTTPException(404, "No matching speech morph metadata")
    return FileResponse(metadata, media_type="application/json",
                        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@app.get("/api/consultations")
async def list_consultations(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return [summary(c) for c in consultations.list()]


@app.post("/api/consultations", status_code=201)
async def create_consultation(body: CreateConsultation):
    persona = find_persona(body.persona_id)
    if persona is None:
        raise HTTPException(422, "Unknown persona")
    title = body.title.strip() or f"Consultation with {persona['name']}"
    return consultations.create(title, body.doctor.strip(), persona)


@app.get("/api/consultations/{id}")
async def get_consultation(id: str, response: Response):
    response.headers["Cache-Control"] = "no-store"
    consultation = consultation_call(consultations.get, id)
    return {**consultation, "appearance": patient_appearance(consultation["persona_id"]),
            "persona": find_persona(consultation["persona_id"])}


@app.patch("/api/consultations/{id}")
async def update_consultation(id: str, body: UpdateConsultation):
    return consultation_call(consultations.update, id, **body.model_dump())


@app.post("/api/consultations/{id}/finish")
async def finish_consultation(id: str):
    return consultation_call(consultations.finish, id)


@app.post("/api/consultations/{id}/submit")
async def submit_consultation(id: str, body: SubmitDiagnosis):
    return consultation_call(consultations.submit, id, body.diagnosis, body.next_steps)


def _evaluable(id):
    consultation = consultation_call(consultations.get, id)
    if consultation["status"] != "evaluation":
        raise HTTPException(409, "Submit the diagnosis before the evaluation")
    rubric = load_rubric(consultation["persona_id"])
    if rubric is None:
        raise HTTPException(404, "No evaluation rubric exists for this patient")
    return consultation, rubric


@app.get("/api/consultations/{id}/evaluation/plan")
async def evaluation_request(id: str, response: Response):
    response.headers["Cache-Control"] = "no-store"
    consultation, rubric = _evaluable(id)
    return evaluation_plan(consultation, rubric)


@app.post("/api/consultations/{id}/evaluation")
async def save_evaluation(id: str, body: SaveEvaluation):
    consultation, rubric = _evaluable(id)
    try:
        evaluation = score_evaluation(consultation, rubric, body.assessment)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    return consultation_call(consultations.save_evaluation, id, evaluation)["evaluation"]


@app.get("/api/diagnostics")
async def diagnostic_catalog():
    return list(ACTIONS.values())


@app.post("/api/voice/sessions/{id}/diagnostics/permission")
async def diagnostic_permission(id: str, body: DiagnosticPermission):
    session = session_or_404(id)
    if session.closed or not session.consultation_id:
        raise HTTPException(409, "Patient permission requires an active consultation voice session")
    return consultation_call(consultations.diagnostic_action, session.consultation_id,
                             body.action_id, f"{session.id}:{body.call_id}", granted=body.granted)


@app.post("/api/voice/sessions/{id}/leave")
async def patient_left(id: str, body: PatientLeft):
    session = session_or_404(id)
    if session.closed or not session.consultation_id:
        raise HTTPException(409, "Leaving requires an active consultation voice session")
    consultation = consultation_call(consultations.patient_left, session.consultation_id, body.reason,
                                     f"{session.id}:{body.call_id}")
    return {"patient_left": consultation["patient_left"]}


@app.post("/api/consultations/{id}/diagnostics/perform")
async def perform_diagnostic(id: str, body: PerformDiagnostic):
    return consultation_call(consultations.diagnostic_action, id, body.action_id, body.request_id)


@app.get("/api/consultations/{id}/diagnostics/{event_id}/images/{name}")
async def diagnostic_image(id: str, event_id: str, name: str):
    consultation = consultation_call(consultations.get, id)
    event = next((e for e in consultation.get("diagnostic_events", []) if e["id"] == event_id), None)
    if not event or event["status"] != "completed" or name not in [image["name"] for image in event["images"]]:
        raise HTTPException(404, "Unknown diagnostic image")
    path = next((p for p in image_files(consultation["persona_id"], event["action_id"]) if p.name == name), None)
    if path is None:
        raise HTTPException(404, "Diagnostic image is no longer available")
    return FileResponse(path, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@app.post("/api/voice/sessions", status_code=201)
async def create_session(body: CreateSession, response: Response):
    response.headers["Cache-Control"] = "no-store"
    instructions = None
    initial_emotion = "neutral"
    simulation_context = []
    gender = None
    if body.consultation_id:
        consultation = consultation_call(consultations.get, body.consultation_id)
        if consultation["status"] != IN_CONVERSATION:
            raise HTTPException(409, "This session is no longer in conversation")
        if consultation.get("patient_left"):
            raise HTTPException(409, "The patient has left the consultation. Finish the session to write your diagnosis.")
        gender = (find_persona(consultation["persona_id"]) or {}).get("gender")
        try:
            instructions = resume_prompt(consultation["persona_id"], consultation["transcript"])
        except KeyError:
            raise HTTPException(409, "The patient prompt for this session no longer exists") from None
        initial_emotion = consultation.get("emotion") or "neutral"
        instructions += diagnostic_context(consultation)
        simulation_context = [e["message"] for e in consultation.get("diagnostic_events", [])[-20:]]
    provider = create_provider()
    config = provider.configuration(instructions, gender)
    try:
        session = store.create(provider.name, config, consultation_id=body.consultation_id)
    except ValueError as exc:
        raise HTTPException(429, str(exc)) from None
    session.emotion = initial_emotion
    connection = provider.connection(config)
    emotion_config = decision_configuration(instructions or config["instructions"], initial_emotion)
    emotion_config["simulation_context"] = simulation_context
    return {"session_id": session.id, "provider": provider.name, "connection": connection,
            "emotion_decision": emotion_config}


@app.post("/api/voice/sessions/{id}/events")
async def session_events(id: str, body: SessionBatch):
    session = session_or_404(id)
    try:
        session.record(body.events, close=body.close)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    if session.consultation_id:
        try:
            consultations.merge_transcript(session.consultation_id, session.id, session.transcripts.values(),
                                           session.emotion_events.values())
        except KeyError:
            pass
    return {"status": "closed" if session.closed else "open", "transcript_items": len(session.transcripts),
            "emotion": session.emotion, "emotion_events": len(session.emotion_events)}


@app.get("/api/voice/sessions/{id}")
async def conversation(id: str, response: Response):
    response.headers["Cache-Control"] = "no-store"
    session = session_or_404(id)
    return {"session_id": id, "provider": session.provider, "closed": session.closed,
            "transcripts": list(session.transcripts.values()), "emotion": session.emotion,
            "emotion_events": list(session.emotion_events.values())}


frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")

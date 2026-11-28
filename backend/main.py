import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from backend.consultations import IN_CONVERSATION, ConsultationError, ConsultationStore, summary
from backend.voice.patient import persona as find_persona, personas as list_personas, resume_prompt
from backend.voice.providers.factory import create_provider
from backend.voice.sessions import SessionStore

load_dotenv(Path(__file__).with_name(".env"))
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
app = FastAPI(title="Virtual patient sessions")
store = SessionStore()
consultations = ConsultationStore(Path(os.getenv("DATA_DIR") or Path(__file__).with_name("data")) / "consultations")


class CreateSession(BaseModel):
    model_config = ConfigDict(extra="forbid")
    consultation_id: str | None = Field(default=None, max_length=64)


class TranscriptBatch(BaseModel):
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
async def personas():
    return list_personas()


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
    return consultation_call(consultations.get, id)


@app.patch("/api/consultations/{id}")
async def update_consultation(id: str, body: UpdateConsultation):
    return consultation_call(consultations.update, id, **body.model_dump())


@app.post("/api/consultations/{id}/finish")
async def finish_consultation(id: str):
    return consultation_call(consultations.finish, id)


@app.post("/api/consultations/{id}/submit")
async def submit_consultation(id: str, body: SubmitDiagnosis):
    return consultation_call(consultations.submit, id, body.diagnosis, body.next_steps)


@app.post("/api/voice/sessions", status_code=201)
async def create_session(body: CreateSession, response: Response):
    response.headers["Cache-Control"] = "no-store"
    instructions = None
    if body.consultation_id:
        consultation = consultation_call(consultations.get, body.consultation_id)
        if consultation["status"] != IN_CONVERSATION:
            raise HTTPException(409, "This session is no longer in conversation")
        try:
            instructions = resume_prompt(consultation["persona_id"], consultation["transcript"])
        except KeyError:
            raise HTTPException(409, "The patient prompt for this session no longer exists") from None
    provider = create_provider()
    config = provider.configuration(instructions)
    try:
        session = store.create(provider.name, config, consultation_id=body.consultation_id)
    except ValueError as exc:
        raise HTTPException(429, str(exc)) from None
    connection = provider.connection(config)
    return {"session_id": session.id, "provider": provider.name, "connection": connection}


@app.post("/api/voice/sessions/{id}/events")
async def transcript_events(id: str, body: TranscriptBatch):
    session = session_or_404(id)
    try:
        session.record(body.events, close=body.close)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    if session.consultation_id:
        try:
            consultations.merge_transcript(session.consultation_id, session.id, session.transcripts.values())
        except KeyError:
            pass
    return {"status": "closed" if session.closed else "open", "transcript_items": len(session.transcripts)}


@app.get("/api/voice/sessions/{id}")
async def conversation(id: str, response: Response):
    response.headers["Cache-Control"] = "no-store"
    session = session_or_404(id)
    return {"session_id": id, "provider": session.provider, "closed": session.closed,
            "transcripts": list(session.transcripts.values())}


frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")

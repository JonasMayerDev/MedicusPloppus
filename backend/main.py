import logging
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from backend.patient.engine import build_setup, public_catalog
from backend.voice.providers.factory import create_provider
from backend.voice.sessions import SessionStore

load_dotenv(Path(__file__).with_name(".env"))
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
app = FastAPI(title="Virtual patient sessions")
store = SessionStore()


class PatientSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    disease_id: str = Field(max_length=100)
    symptom_ids: list[str] = Field(max_length=50)
    traits: dict[str, int] = Field(default_factory=dict, max_length=50)


class CreateSession(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient: PatientSettings | None = None


class TranscriptBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    events: list[dict] = Field(default_factory=list, max_length=1000)
    close: bool = False


def session_or_404(id):
    try:
        return store.get(id)
    except KeyError:
        raise HTTPException(404, "Unknown or expired session") from None


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/api/patient/catalog")
async def patient_catalog():
    return public_catalog()


@app.post("/api/voice/sessions", status_code=201)
async def create_session(body: CreateSession, response: Response):
    response.headers["Cache-Control"] = "no-store"
    setup = None
    if body.patient:
        try:
            setup = build_setup(body.patient.model_dump())
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
    provider = create_provider()
    config = provider.configuration(setup)
    try:
        session = store.create(provider.name, config)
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

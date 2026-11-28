import logging
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket
from fastapi.staticfiles import StaticFiles

from backend.voice.gateway import VoiceSession
from backend.voice.providers.openai import OpenAIProvider

load_dotenv(Path(__file__).with_name(".env"))
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
app = FastAPI(title="Virtual patient voice proxy")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.websocket("/ws/voice")
async def voice(websocket: WebSocket):
    await websocket.accept()
    await VoiceSession(websocket, OpenAIProvider()).run()


# The container serves the Vite build from the same origin as the WebSocket.
# Local development continues to use Vite when no build directory exists.
frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")

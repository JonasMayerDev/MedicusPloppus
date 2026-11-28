# Medicus Ploppus — virtual patient

React + TypeScript/Vite frontend, Python/FastAPI backend. **Audio connects directly
from the browser to OpenAI over WebRTC.** The backend chooses the patient, model
and voice and stores/logs transcripts forwarded by the browser. No audio proxy,
PCM conversion, database, authentication or agent framework.

## Run

Requires Python ≥ 3.11 with `venv`, Node.js ≥ 22, and an OpenAI key with access to
the configured models. Use localhost or HTTPS for microphone access.

From the project root:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
cp backend/.env.example backend/.env
uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**, enter your API key and start Voice Mode. Speak to
Alex in English; speak during an answer to test interruptions. Native WebRTC
handles audio playback. Stop releases the microphone immediately, ends the
connection, and syncs a final transcript snapshot. The transcript remains visible.

The API key is saved in a JavaScript-readable cookie for **30 days**. The UI has a
delete button. The cookie uses `SameSite=Strict`, and `Secure` on HTTPS. Backend API
fetches use `credentials: "omit"`; the key is used only to authenticate the direct
OpenAI request. As with any same-origin cookie, normal page requests can include
it in their Cookie header; the backend does not read or use it. No backend API key
or ephemeral credentials are needed.

## Backend configuration

Edit `backend/.env` and restart the backend/container:

```dotenv
VOICE_PROVIDER=gpt_live
OPENAI_LIVE_MODEL=gpt-live-1.1
OPENAI_LIVE_VOICE=stone
OPENAI_LIVE_BACKEND_MODEL=gpt-6-luna
```

`PATIENT_SYSTEM_PROMPT` sets the fallback patient used when a session is created
without UI settings (`{}`). Defaults live in `backend/voice/patient.py`. Live uses the same patient facts for
its voice prompt and Responses reasoning backend. Optional
`OPENAI_LIVE_INSTRUCTIONS` / `OPENAI_LIVE_BACKEND_INSTRUCTIONS` override those
separately. Config is chosen on the backend, then supplied to the browser to
establish the direct session; it is not hidden from the browser.

`VOICE_PROVIDER=openai_realtime` selects the existing GA Realtime adapter with
`OPENAI_REALTIME_MODEL`, `OPENAI_VOICE` and `OPENAI_TRANSCRIPTION_MODEL`.
Live has native input/output captions. Realtime uses its configured input
transcription model for captions alongside the native audio conversation.

Provider-specific session configuration is in `backend/voice/providers/`;
native event normalization is in `frontend/src/voice/normalize.js`.
Frontend captions and application state use TypeScript types, while the small
browser transport modules are plain ES modules reusable in dependency-free tests.

## Patient setup

The setup panel configures the patient before a consultation:

1. **Specialty**: Dermatology, Neurology, Psychology, Trauma & Emergency.
2. **Condition**: three cases per specialty with a diagnostic difficulty of 1–5.
3. **Symptoms**: all typical symptoms are active. Unticked symptoms are denied by
   the patient, and facts that depend on them (`requires`) are dropped.
4. **Character**: 11 bipolar sliders (e.g. Reserved ↔ Outspoken, Distrustful ↔
   Trusting, Downplaying ↔ Dramatizing) plus presets. Talkativeness, trust and
   shame set how readily facts are revealed over time. For `openai_realtime`,
   talkativeness also sets the VAD silence before the patient answers (outspoken
   patients jump in faster).

The difficulty meter (Easy < 25 ≤ Medium < 60 ≤ Hard) is a UI estimate from the
disease difficulty, removed symptoms and how far sliders point to their harder ends
(`frontend/src/patient/difficulty.ts`, weights in the catalog).

Cases, symptoms and trait texts live in `backend/patient/catalog.json`; the prompt
builder is `backend/patient/engine.py`. `GET /api/patient/catalog` returns only what
the UI needs (no facts, beliefs or prompt texts). `POST /api/voice/sessions` accepts
`{"patient": {"disease_id", "symptom_ids", "traits": {id: 0..100}}}`. Cases are
illustrative and not medically validated.

## Backend conversation access

| Endpoint | Purpose |
| --- | --- |
| `POST /api/voice/sessions` with `{}` | Returns session ID, provider, connection URL and backend-selected config |
| `POST /api/voice/sessions/{id}/events` | Receives transcript snapshots in `{events: [...], close: false}` |
| `GET /api/voice/sessions/{id}` | Returns accumulated user/assistant transcripts and closed status |
| `GET /health` | Healthcheck |

Snapshots contain `item_id`, `role`, `text`, `final`, `interrupted`, `sequence`
and `type: "transcript"`. Updates are batched every 200 ms. The backend ignores
duplicate/outdated snapshots and logs accepted text on INFO. Stop sends a complete
final snapshot with `close: true` to repair transient synchronization failures.
If transcript delivery fails, the UI shows it without tearing down working audio.

Session state is in memory, expires one hour after creation and is limited to
128 sessions / 1,000 transcript items per session. Restart clears it; use a single
Uvicorn worker. Live captions are grouped per speaker using timestamp gaps; these
display segments are not guaranteed conversational turns. Forwarded transcripts
are client-reported, not an independent server-side observation of OpenAI.

## Docker

```bash
docker build -t medicus-ploppus .
docker run --rm --name medicus-ploppus -p 127.0.0.1:8000:8000 --env-file backend/.env medicus-ploppus
```

Open **http://localhost:8000** and enter the key there. The multi-stage image
builds the frontend and serves it with FastAPI on the same port. `.env` files are
excluded from the image. For hosting, forward `/api` to FastAPI and use HTTPS.

## Verification

```bash
python3 -m unittest discover -s backend/tests -v
cd frontend
npm test
npm run build
```

Tests cover config ownership, isolated session state, duplicate updates, final
snapshot repair, native media tracks, direct requests, both providers, microphone
cleanup, independent transcript synchronization and cookie persistence.
The browser tests also run without Node using `gjs -m frontend/tests/client.test.mjs`.
Executed here: 14 backend unit tests and 12 simulated browser checks passed.
The React build, FastAPI HTTP integration and a real voice session could not be
run in this environment because Node.js and installed backend dependencies are
unavailable. The working standalone browser test is retained for comparison.

Manual checks: Start, speech/audio in both directions, overlapping speech,
transcripts in the UI/backend log, Stop, restart, cookie restoration after refresh
and cookie deletion. Test both providers separately with suitable model access.

The standalone diagnostic page remains available at `/direct-live.html` with
the original Try-it-out config. It does not use backend patient/session state.

Sources: [OpenAI WebRTC](https://developers.openai.com/api/docs/guides/voice-webrtc),
[GPT Live sessions](https://developers.openai.com/api/docs/guides/live-conversations).

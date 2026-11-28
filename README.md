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
the patient (e.g. Mia, in German); speak during an answer to test interruptions. Native WebRTC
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

Patient prompts live in `backend/patient/`, one Markdown file per persona (see
below). Live uses the same patient facts for
its voice prompt and Responses reasoning backend. Optional
`OPENAI_LIVE_INSTRUCTIONS` / `OPENAI_LIVE_BACKEND_INSTRUCTIONS` override those
separately. Config is chosen on the backend, then supplied to the browser to
establish the direct session; it is not hidden from the browser.

`VOICE_PROVIDER=openai_realtime` selects the existing GA Realtime adapter with
`OPENAI_REALTIME_MODEL`, `OPENAI_VOICE` and `OPENAI_TRANSCRIPTION_MODEL`.
Live has native input/output captions. Realtime uses its configured input
transcription model for captions alongside the native audio conversation.

Provider-specific session configuration is in `backend/voice/providers/`;
native event normalization is in `frontend/src/voice/normalize.ts`.
The frontend uses React + TypeScript. Transport, cookie handling, event
normalization and tests are TypeScript too, with strict type checking.

## Training sessions

The UI is organised around training sessions (`#/` list, `#/new` patient choice,
`#/sessions/{id}`). Each session moves through three states:

| Status | Opens as |
| --- | --- |
| `in_conversation` | Patient view (face, body inset) + live chat. "Continue later" pauses; "Finish session" moves on. |
| `diagnosis_pending` | Editable diagnosis and next steps. "Continue later" saves a draft; "Submit" is final. |
| `evaluation` | Read-only diagnosis and conversation record. |

Sessions are stored as JSON files in `backend/data/consultations/` (override with
`DATA_DIR`; gitignored). A session can span several voice connections: when it is
resumed, the patient prompt includes the conversation so far.

Personas: every `backend/patient/prompt_patient_<n>_<slug>.md` appears on the
patient selection page (ordered by `<n>`, id `<slug>`) and its content is that
patient's system prompt. New files show up without a restart. An optional front
matter block at the top sets the card (`name`, `age`, `summary`, `difficulty` 1–5);
it is not sent to the model:

```markdown
---
name: Mia Wagner
age: 27
summary: Seit drei Wochen stark juckende, gerötete Armbeugen.
difficulty: 3
---
# ROLLE: …
```

| Endpoint | Purpose |
| --- | --- |
| `GET /api/personas` | Selectable patients |
| `GET/POST /api/consultations` | List sessions (newest first) / create `{persona_id, title, doctor}` |
| `GET/PATCH /api/consultations/{id}` | Full session / update `elapsed_seconds` or diagnosis draft |
| `POST /api/consultations/{id}/finish` | Conversation → diagnosis pending |
| `POST /api/consultations/{id}/submit` | `{diagnosis, next_steps}` → evaluation (read-only) |

## Backend conversation access

| Endpoint | Purpose |
| --- | --- |
| `POST /api/voice/sessions` with `{}` or `{consultation_id}` | Returns session ID, provider, connection URL and backend-selected config |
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
docker run --rm --name medicus-ploppus -p 127.0.0.1:8000:8000 -v medicus-data:/app/backend/data --env-file backend/.env medicus-ploppus
```

The `medicus-data` volume keeps training sessions across container restarts.
Open **http://localhost:8000** and enter the key under Settings. The multi-stage image
builds the frontend and serves it with FastAPI on the same port. `.env` files are
excluded from the image. For hosting, forward `/api` to FastAPI and use HTTPS.

## Verification

```bash
python3 -m unittest discover -s backend/tests -v
cd frontend
npm test
npm run typecheck
npm run build
```

Tests cover config ownership, isolated session state, duplicate updates, final
snapshot repair, native media tracks, direct requests, both providers, microphone
cleanup, independent transcript synchronization and cookie persistence.
The TypeScript browser tests run through `tsx` and Node's test runner. Tests have
their own TypeScript configuration in `frontend/tests`; the normal build checks
and bundles only the application. Install dependencies with
`npm install` after updating this checkout. With nvm available, run `nvm install`
and `nvm use` from the project root; `.nvmrc` selects Node 22.

Manual checks: Start, speech/audio in both directions, overlapping speech,
transcripts in the UI/backend log, Stop, restart, cookie restoration after refresh
and cookie deletion. Test both providers separately with suitable model access.
Sources: [OpenAI WebRTC](https://developers.openai.com/api/docs/guides/voice-webrtc),
[GPT Live sessions](https://developers.openai.com/api/docs/guides/live-conversations).

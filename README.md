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

Open **http://localhost:5173**, add your API key under Settings and start a conversation. Speak to
the patient (e.g. Mia, in German); speak during an answer to test interruptions. Native WebRTC
handles audio playback. Stop releases the microphone immediately, ends the
connection, and syncs a final transcript snapshot. The transcript remains visible.

The API key is saved in a JavaScript-readable cookie for **30 days**. The UI has a
delete button. The cookie uses `SameSite=Strict`, and `Secure` on HTTPS. Backend API
fetches use `credentials: "omit"`; the key is used only to authenticate the direct
OpenAI requests. As with any same-origin cookie, normal page requests can include
it in their Cookie header; the backend does not read or use it. No backend API key
or ephemeral credentials are needed.

## Backend configuration

Edit `backend/.env` and restart the backend/container:

```dotenv
VOICE_PROVIDER=gpt_live
OPENAI_LIVE_MODEL=gpt-live-1.1
OPENAI_LIVE_VOICE_FEMALE=gleam
OPENAI_LIVE_VOICE_MALE=meridian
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

## Automatic emotion assessment

Every two seconds, the browser checks for new conversation text and sends it to
[OpenAI Decisions](https://developers.openai.com/api/docs/guides/decisions) using
`gpt-6-luna` and the same browser API key. The backend supplies the model and
classification question; `OPENAI_EMOTION_MODEL` selects the decision model
(currently the Decisions API supports `gpt-6-luna`). The patient profile, previous
emotion and most recent 40 transcript segments (at most 16,000 text characters)
are included. Partial transcripts are assessed too. Empty or unchanged snapshots
are skipped to limit cost; at most one request runs at a time, with an 8s timeout.
The backend supplies the selected patient's text in `emotion_decision.patient_text`,
including previous conversation when resuming. Classification instructions ask
for realistic reactions consistent with this person's personality, fears and
medical situation, with proportionate changes and emotional continuity.

`neutral` is the default resting state and uses the standard face when no neutral
variant is supplied. Routine questions and polite conversation normally stay
neutral, while recognizable mild worry, doubt, hope or relief can show an emotion
without the patient explicitly naming or repeating the feeling. A routine
follow-up does not erase a still-relevant feeling. A non-neutral result must
have a reported choice probability of at least `min_emotion_probability: 0.65`;
weaker or missing probabilities fall back to neutral. This score is a model
estimate, not a guarantee of correct classification. The eight-second dwell time
limits switches between expressive moods; a return to neutral is not delayed.
Clear anger or pain can still interrupt that hold. Existing sessions need a new
voice connection to receive the updated policy.

The surprised resting and speaking portraits now depict an unwelcome surprise.
Their exact generation prompts are in
[the surprise asset notes](backend/patient_assets/mia-wagner/appearance/face/surprised/README.md).

Choices include `happy`, `sad`, `angry`, `fearful`,
`skeptical`, `hopeful`, `pain`, `nervous`, `surprised` and `disappointed`. The legacy
`dead` state requires an explicitly established death in the simulation. Changes update the badge, the patient portrait's expression,
and add a small chat notice. They
are forwarded as `emotion.updated` events and logged on INFO with session ID,
decision ID, model and emotion. Repeated identical emotions do not spam the chat
or backend. Voice emotion tools and forced emotion delegation have been removed.
The current emotion and decision history are saved with the consultation JSON;
resuming restores that emotion as the classifier's initial state. Existing
consultation files without emotion fields continue to work. This changes the
displayed emotion, not the voice model's emotional delivery.

Stop cancels polling and in-flight decisions immediately. Decision failures show
an error and retry on a later tick without stopping voice audio. The key continues
to be used only in direct OpenAI requests. A two-second interval is a polling
cadence, not a guarantee of two-second latency or perfect emotion classification.

Mia has ten generated expression variants at
`backend/patient_assets/mia-wagner/appearance/face/{emotion}/face.png`. Each edit
uses the same original portrait and transparent 1312×1199 framing. The frontend
keeps original hair/clothing/outline pixels and masks in only the new facial
expression; it holds the previous expression until its replacement loads.
The full prompt set is recorded in the face folder README. Reload the page and
start a new voice connection after updating the supported emotions.

## Patient speech animation

Mia's ten living expressions and default portrait each have an AI-generated open
speech state. The portrait and registered face overlay in the full-body view animate from the **remote
patient audio track only**, using local Web Audio energy analysis. The user's
microphone and transcript timing do not drive the mouth. Silence, Stop and
muted/paused playback restore the resting expression; `dead` disables speech.
This is an opening/closing prototype rather than phoneme-accurate lip sync.

Emotion transitions remain smooth while the patient speaks: the renderer blends
the resting/open states of both emotions together. A fixed face mask keeps hair
and clothing stable. Image generation prompts and paths are listed in the
[face asset guide](backend/patient_assets/mia-wagner/appearance/face/README.md).
The microphone/audio-file experiment remains available at `#/speech-preview`.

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
summary: Itchy, red elbow creases for three weeks, worst at night.
difficulty: 3
gender: female
---
# ROLLE: …
```

`gender` (`female`/`male`) picks a matching voice: GPT Live `gleam`/`meridian` (English voices),
Realtime `marin`/`cedar`, overridable via `OPENAI_LIVE_VOICE_FEMALE`/`_MALE` and
`OPENAI_VOICE_FEMALE`/`_MALE`. Personas without a gender use `OPENAI_LIVE_VOICE` / `OPENAI_VOICE`.

If the doctor provokes the patient too much, the patient may walk out: it says one angry
farewell and calls `leave_consultation` (`POST /api/voice/sessions/{id}/leave`). The doctor's
microphone is muted, the call ends once the farewell has been spoken, and the session moves
to diagnosis. A consultation the patient has left can no longer be resumed. Each persona prompt
defines its own limits.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/personas` | Selectable patients |
| `GET/POST /api/consultations` | List sessions (newest first) / create `{persona_id, title, doctor}` |
| `GET/PATCH /api/consultations/{id}` | Full session / update `elapsed_seconds` or diagnosis draft |
| `POST /api/consultations/{id}/finish` | Conversation → diagnosis pending |
| `POST /api/consultations/{id}/submit` | `{diagnosis, next_steps}` → evaluation (read-only) |

## Diagnostic examinations and patient consent

Patient body/face portraits live separately from findings:
`backend/patient_assets/{persona_id}/appearance/body/` for the full body,
`appearance/face/default/` for the standard close-up, and `appearance/face/{emotion}/`
for the supported emotion IDs above. Put one transparent PNG/WebP in each desired
folder. A missing emotion image falls back to the standard face; if no image is
available, the SVG drawing remains visible. See the
[patient image guide](backend/patient_assets/README.md) for sizing and placement.

Ask the patient for permission before examining a body area or making a referral.
The patient uses `set_diagnostic_permission(action_id, granted)` to approve,
decline or withdraw permission for that specific action. It may ask for an
explanation or need convincing, depending on its personality. GPT Live delegates
permission decisions to its Responses model; Realtime calls the tool directly.
Approval does not automatically perform the action.

Switch the avatar to **Body** and click an area. Without consent, the examination
is blocked and logged in chat; `session.instructions.append` steers Live to react
to the attempted examination. Realtime receives the same context as a system
conversation item. This incident also enters the independent emotion assessment,
even if no new speech has been transcribed. **Diagnostics** in the patient panel opens
X-ray, ultrasound, MRI and blood test actions; each stays disabled until approved.
The backend checks permission again before returning any finding.

Put zero or more images in each patient's action directory. For example:

```text
backend/patient_assets/mia-wagner/body/left_hand/01_front.jpg
backend/patient_assets/mia-wagner/body/left_hand/02_back.jpg
backend/patient_assets/mia-wagner/diagnostics/xray/01_chest.png
```

See [the asset folder guide](backend/patient_assets/README.md) for all action IDs
and formats. Empty folders return “No abnormal findings”. No example medical findings are invented.
Popups over the patient panel cycle through all views using buttons or arrow
keys; Escape closes them. The chat includes a thumbnail and a button to reopen
the finding. Permissions, attempts and image references persist with the
consultation, including in the later diagnosis/evaluation conversation record.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/diagnostics` | Body/referral action catalogue |
| `POST /api/voice/sessions/{id}/diagnostics/permission` | Model tool result `{call_id, action_id, granted}` |
| `POST /api/consultations/{id}/diagnostics/perform` | Execute `{request_id, action_id}` after the backend consent check |
| `GET /api/consultations/{id}/diagnostics/{event_id}/images/{filename}` | Retrieve a recorded finding |

Start a new voice connection after updating the tool configuration. In dev, no
image rebuild is needed; the release includes the patient asset folders at build.

## Backend conversation access

| Endpoint | Purpose |
| --- | --- |
| `POST /api/voice/sessions` with `{}` or `{consultation_id}` | Returns session ID, provider, connection URL and backend-selected config |
| `POST /api/voice/sessions/{id}/events` | Receives transcripts and emotion changes in `{events: [...], close: false}` |
| `GET /api/voice/sessions/{id}` | Returns transcripts, current emotion, emotion decision history and closed status |
| `GET /health` | Healthcheck |

Snapshots contain `item_id`, `role`, `text`, `final`, `interrupted`, `sequence`
and `type: "transcript"`. Updates are batched every 200 ms. The backend ignores
duplicate/outdated snapshots and logs accepted text on INFO. Stop sends a complete
final snapshot including emotion events with `close: true` to repair transient synchronization failures.
If transcript delivery fails, the UI shows it without tearing down working audio.

Session state is in memory, expires one hour after creation and is limited to
128 sessions / 1,000 transcript and emotion items combined per session. Restart clears it; use a single
Uvicorn worker. Live captions are grouped per speaker using timestamp gaps; these
display segments are not guaranteed conversational turns. Forwarded transcripts
are client-reported, not an independent server-side observation of OpenAI.

## Docker

For development, run the source through bind mounts and automatic reload:

```bash
docker compose -f compose.dev.yaml up --build
```

Open **http://localhost:5173**. React/TypeScript/CSS changes appear through Vite
hot reload; Python changes restart Uvicorn automatically. Subsequent starts need
only `docker compose -f compose.dev.yaml up`. Local Node.js/Python installations
are not needed. Stop an existing container on port 8000 before starting this stack.
After a backend reload, begin a new voice session because its session state is in memory.
The dev stack stores consultations in the `medicus-dev-data` volume; the release
uses a separate `medicus-data` volume. Neither volume is removed by a normal `down`.
After first updating to the new UI, rebuild the frontend once for its added font
dependencies: `docker compose -f compose.dev.yaml up --build`.

After changing `backend/.env`, run
`docker compose -f compose.dev.yaml restart backend` and start a new voice session.
Dependencies are installed when building the images, not during container startup.
After changing Python dependencies, rebuild just the backend with
`docker compose -f compose.dev.yaml up --build backend`. After changing frontend
dependencies, rebuild the frontend with `docker compose -f compose.dev.yaml up --build frontend`.
The frontend healthcheck distinguishes a running Vite server from a merely running
container. For visible build diagnostics use
`docker compose -f compose.dev.yaml --progress plain build frontend`.
Stop the dev stack with
`docker compose -f compose.dev.yaml down`.

For a bundled release without source mounts or hot reload:

```bash
docker compose -f compose.release.yaml build
docker compose -f compose.release.yaml up -d --no-build
```

The `medicus-data` volume keeps training sessions across container restarts.
Open **http://localhost:8000** and enter the key under Settings. The multi-stage image
builds the frontend and serves it with FastAPI on the same port. `.env` files are
excluded from the image. For hosting, forward `/api` to FastAPI and use HTTPS.

The release uses the local image `medicus-ploppus:0.1.0` and never pulls a newer
app image automatically. Editing source files has no effect on this container.
`backend/.env` is read as container environment at creation, not mounted.
Stop the dev stack first if it uses port 8000.

For an intentional update, build and select a new version:

```bash
RELEASE_VERSION=0.2.0 docker compose -f compose.release.yaml build
RELEASE_VERSION=0.2.0 docker compose -f compose.release.yaml up -d --no-build
```

Keep setting the same `RELEASE_VERSION` for subsequent Compose commands; without
it the default is `0.1.0`. Stop with `docker compose -f compose.release.yaml down`.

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
and cookie deletion. Also check natural emotion changes without requesting a tool,
backend emotion logs, and Stop during an in-flight decision. Test both providers separately with suitable model access.
Sources: [OpenAI WebRTC](https://developers.openai.com/api/docs/guides/voice-webrtc),
[GPT Live sessions](https://developers.openai.com/api/docs/guides/live-conversations).

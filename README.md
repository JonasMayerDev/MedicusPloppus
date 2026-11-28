# Medicus Ploppus — Voice-Prototyp

React/TypeScript/Vite ↔ FastAPI-WebSocket-Proxy ↔ OpenAI Realtime **GA**.
PCM16 LE, mono, 24 kHz in beide Richtungen; serverseitiges VAD. Der englische
Testpatient Alex wartet auf die erste Frage. API-Key und Patientenprompt bleiben
im Backend. Keine Datenbank, Authentifizierung oder Agenten-Frameworks.

## Start

Voraussetzungen: Python ≥ 3.11 (inklusive `venv`), Node.js ≥ 22, OpenAI-API-Key
mit Zugriff auf ein Realtime-Modell und Mikrofonzugriff über localhost/HTTPS.

Im Projektverzeichnis:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
cp backend/.env.example backend/.env
# In backend/.env OPENAI_API_KEY eintragen
uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

Zweites Terminal:

```bash
cd frontend
npm install
npm run dev
```

Öffne **http://localhost:5173**, starte Voice Mode, erlaube das Mikrofon und
stelle eine Frage auf Englisch. Zum Unterbrechen einfach während Alex' Antwort
sprechen. Stop beendet die Sitzung; das Transkript bleibt bis zum nächsten Start
sichtbar. Kopfhörer vermeiden, dass Alex' Stimme erneut vom Mikrofon erfasst wird.

`backend/.env` konfiguriert `OPENAI_REALTIME_MODEL` (Standard:
`gpt-realtime-2.1`, alternativ z. B. `gpt-realtime` je nach Account-Zugriff),
`OPENAI_VOICE`, `OPENAI_TRANSCRIPTION_MODEL` und optional `PATIENT_SYSTEM_PROMPT`.
Vite leitet `/ws` an Port 8000 weiter. Für einen gehosteten Frontend-Build muss
der Webserver denselben WebSocket-Pfad an FastAPI weiterleiten und HTTPS nutzen.

## Docker

Das Multi-Stage-Image baut das Frontend und liefert es zusammen mit dem Backend
auf Port 8000 aus. Den API-Key erst beim Start übergeben:

```bash
docker build -t medicus-ploppus .
docker run --rm --name medicus-ploppus -p 127.0.0.1:8000:8000 --env-file backend/.env medicus-ploppus
```

Öffne **http://localhost:8000**. `backend/.env` wie oben aus der Vorlage erstellen;
die Datei wird durch `.dockerignore` vom Image ausgeschlossen. Der Container läuft
als unprivilegierter Benutzer und hat einen Healthcheck auf `/health`.

## Protokoll und Unterbrechungen

Nur JSON zwischen Browser und Backend; Audio wird als Base64 ohne WAV-Header übertragen.

| Richtung | Event | Inhalt |
| --- | --- | --- |
| Browser → Backend | `audio.append` | `audio`: PCM16, 100-ms-Chunks |
| Browser → Backend | `playback.cleared` | `interrupt_id`, `items`: Item-ID, Content-Index, `played_ms` |
| Browser → Backend | `stop` | Sitzung beenden |
| Backend → Browser | `session.ready` | `session_id`, `sample_rate` |
| Backend → Browser | `audio.delta` | `item_id`, `content_index`, `audio` |
| Backend → Browser | `playback.clear` | `interrupt_id` |
| Backend → Browser | `speech.started` / `speech.stopped` | VAD-Status, bei Start `item_id` |
| Backend → Browser | `transcript` | `item_id`, `role`, vollständiger bisheriger `text`, `final`, `interrupted` |
| Backend → Browser | `error` | `message` |

Alle Provider-Events und die GA-Session-Konfiguration liegen in
`backend/voice/providers/openai.py`. Der Gateway enthält nur das Browser-Protokoll,
Sitzungszustand und Transcript-Logging. Ein späterer Adapter implementiert den
kleinen `VoiceProvider`-Vertrag; das Frontend bleibt unverändert.

VAD bricht die laufende OpenAI-Antwort automatisch ab. Der Browser stoppt und
leert sein Playback bei `playback.clear` und meldet für unvollständig gehörte
Audio-Items die abgespielten Millisekunden. Der Adapter sendet daraufhin
`conversation.item.truncate`, auch wenn die Antwort bereits vollständig generiert,
aber noch im Browser gepuffert ist. Verspätete Audio-Deltas abgebrochener Antworten
werden verworfen. Die Zeitmessung nutzt den AudioContext-Takt, berücksichtigt
Ausgabelatenz und zählt Pausen zwischen Chunks nicht als abgespieltes Audio.

Ein exaktes Wort-zu-Audio-Alignment liefert die API nicht. Das UI markiert deshalb
generierten Text unterbrochener Antworten als möglicherweise teilweise ungehört;
der Modellkontext wird anhand der Audiodauer gekürzt. Transkripte liegen nur für
die Lebensdauer der Verbindung im Backend-Speicher; Text-Updates werden mit
Session- und Item-ID auf INFO geloggt.

## Tests

```bash
python3 -m unittest discover -s backend/tests -v
cd frontend
npm test
npm run build
```

Die Backend-Tests brauchen nur Python: Sie verbinden den echten Gateway und
OpenAI-Adapter mit simulierten Browser-/Provider-Verbindungen. Sie prüfen
Audio-Weiterleitung, Transkripte, Unterbrechung samt Kontextkürzung, verspätete
Deltas, Verbindungsabbruch, Stop während des Handshakes und Ressourcenfreigabe.
Frontend-Tests prüfen PCM, Worklet-Chunking, Playback-Timing, Buffer-Leeren,
Mikrofonfreigabe und den WebSocket-Lebenszyklus mit simulierten Browser-APIs.

Manueller Live-Smoke-Test mit API-Key:

1. Start → Mikrofon erlauben → „Hello Alex, what brings you in today?“ fragen.
2. Beide Transkripte und dieselben Texte im Backend-Log prüfen; Alex hören.
3. Während Alex spricht „Sorry, how long have you had this cough?“ sagen.
   Gepufferte Antwort muss stoppen; Alex soll auf die neue Frage antworten.
4. Stop → keine weitere Audioausgabe, Mikrofonindikator aus. Erneut starten.
5. Auch während Verbindung/Mikrofonfreigabe stoppen und Backend während eines
   Gesprächs beenden: Das Mikrofon muss jeweils freigegeben werden.

Ausführungsstand dieser Entwicklungsumgebung: 12 Offline-Backend-Tests und ein
direkter JavaScript-Test des AudioWorklets (Chunking/PCM16) bestanden.
Frontend-Tests/Build und echtes Mikrofon/OpenAI konnten hier nicht ausgeführt
werden: Node.js und installierbare Backend-Abhängigkeiten fehlen; die Shell
konnte GitHub/PyPI nicht erreichen. Der Live-Smoke-Test steht noch aus.

Referenzen: [xAI-Beispiel](https://github.com/xai-org/xai-cookbook/tree/main/examples/voice-agent-web),
[OpenAI Realtime GA](https://developers.openai.com/api/docs/guides/realtime-conversations),
[OpenAI-Demo](https://github.com/openai/openai-agents-python/tree/main/examples/realtime/app).
Herkunft und Lizenz des Audio-Codes: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

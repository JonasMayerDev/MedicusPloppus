import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Consultation, TranscriptEntry } from "../api";
import { BodyFigure, FaceFigure } from "../components/PatientFigure";
import StatusBadge from "../components/StatusBadge";
import DiagnosticCard from "../components/DiagnosticCard";
import DiagnosticGallery from "../components/DiagnosticGallery";
import PatientPreview from "../components/PatientPreview";
import type { DiagnosticAction, DiagnosticEvent, DiagnosticUpdate } from "../diagnostics";
import { formatDuration } from "../format";
import { navigate, paths } from "../router";
import { VoiceClient } from "../voice/client";
import { AudioMouthDriver, audibleMouthOpening } from "../voice/audioMouth.js";
import { readApiKey } from "../voice/key-cookie";
import { EMOTION_ICONS, EMOTION_LABELS } from "../voice/emotion";
import type { Emotion, VoiceStatus } from "../voice/protocol";

const TARGET_SECONDS = 30 * 60;

const voiceLabel: Record<VoiceStatus, string> = {
  idle: "Microphone off", connecting: "Connecting …", listening: "Listening",
  speaking: "You are speaking", stopping: "Pausing …",
};

type Props = { consultation: Consultation; onChanged: () => void; onOpenSettings: () => void };
type ChatEntry = TranscriptEntry | DiagnosticEvent | { key: string; emotion: Emotion; created_at: number };

export default function ChatView({ consultation, onChanged, onOpenSettings }: Props) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [live, setLive] = useState<ChatEntry[]>([]);
  const [emotion, setEmotion] = useState<Emotion | null>(consultation.emotion ?? null);
  const [permissions, setPermissions] = useState(consultation.diagnostic_permissions ?? {});
  const [diagnosticEvents, setDiagnosticEvents] = useState(consultation.diagnostic_events ?? []);
  const [diagnosticActions, setDiagnosticActions] = useState<DiagnosticAction[]>([]);
  const [finding, setFinding] = useState<DiagnosticEvent | null>(null);
  const [showReferrals, setShowReferrals] = useState(false);
  const [performing, setPerforming] = useState(false);
  const [error, setError] = useState("");
  const [missingKey, setMissingKey] = useState(false);
  const [view, setView] = useState<"face" | "body">("face");
  const [elapsed, setElapsed] = useState(consultation.elapsed_seconds);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const client = useRef<VoiceClient | null>(null);
  const connection = useRef(0);
  const idleWaiters = useRef<(() => void)[]>([]);
  const elapsedRef = useRef(elapsed);
  const audio = useRef<HTMLAudioElement | null>(null);
  const patientOpening = useRef(0);
  const mouthDriver = useRef<AudioMouthDriver | null>(null);
  const speakingRef = useRef(false);
  const [patientTalking, setPatientTalking] = useState(false);
  const [patientAudioActive, setPatientAudioActive] = useState(false);
  const end = useRef<HTMLDivElement | null>(null);

  const connected = status === "listening" || status === "speaking";
  const running = status !== "idle";
  const entries: ChatEntry[] = [...consultation.transcript, ...live, ...diagnosticEvents]
    .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0));
  const last = live.filter((entry): entry is TranscriptEntry => "role" in entry).at(-1);
  const firstName = consultation.persona_name.split(" ")[0];

  elapsedRef.current = elapsed;
  const saveElapsed = () => api.update(consultation.id, { elapsed_seconds: elapsedRef.current }).catch(() => undefined);

  useEffect(() => {
    if (!connected) return;
    const timer = setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [connected]);

  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [entries.length, last?.text]);

  useEffect(() => {
    let active = true;
    api.diagnostics().then((actions) => { if (active) setDiagnosticActions(actions); })
      .catch(() => { if (active) setError("Diagnostic actions could not be loaded."); });
    return () => { active = false; };
  }, []);

  function recordDiagnostic(update: DiagnosticUpdate) {
    setPermissions(update.permissions);
    setDiagnosticEvents((previous) => previous.some((event) => event.id === update.event.id) ? previous : [...previous, update.event]);
    client.current?.observeDiagnostic(update.event);
  }

  async function examine(actionId: string) {
    if (performing || leaving) return;
    const action = diagnosticActions.find((action) => action.id === actionId);
    if (!action) return;
    if (action.kind === "body" && !connected) { setError("Start the conversation before examining the patient."); return; }
    setPerforming(true);
    setError("");
    try {
      const update = await api.performDiagnostic(consultation.id, actionId, crypto.randomUUID());
      recordDiagnostic(update);
      if (["completed", "normal", "irrelevant"].includes(update.event.status)) setFinding(update.event);
    } catch (e) { setError(e instanceof Error ? e.message : "The examination failed."); }
    finally { setPerforming(false); }
  }

  // Leaving the page any other way (back button, closing the tab) still ends the call cleanly.
  useEffect(() => {
    const cleanup = () => { client.current?.stop(); stopPatientMouth(); void saveElapsed(); };
    window.addEventListener("pagehide", cleanup);
    return () => { window.removeEventListener("pagehide", cleanup); cleanup(); };
  }, []);

  function stopPatientMouth() {
    const previous = mouthDriver.current;
    mouthDriver.current = null;
    previous?.dispose();
    patientOpening.current = 0;
    speakingRef.current = false;
    setPatientTalking(false);
    setPatientAudioActive(false);
  }

  function preparePatientMouth() {
    stopPatientMouth();
    if (typeof AudioContext === "undefined") return;
    try {
      const next = new AudioMouthDriver(({ opening }) => {
        if (mouthDriver.current !== next) return;
        patientOpening.current = audibleMouthOpening(opening, audio.current);
        const speaking = patientOpening.current > .03;
        if (speaking !== speakingRef.current) { speakingRef.current = speaking; setPatientTalking(speaking); }
      }, { floor: .008, sensitivity: 1.2 });
      mouthDriver.current = next;
      // Create/resume on the Start click; attach only the remote stream later.
      void next.resume().catch(() => { if (mouthDriver.current === next) stopPatientMouth(); });
    } catch { stopPatientMouth(); }
  }

  function start() {
    if (client.current || !audio.current) return;
    const key = readApiKey();
    if (!key.trim()) {
      setMissingKey(true);
      setError("Add your OpenAI API key in the settings to talk to the patient.");
      return;
    }
    setError("");
    setMissingKey(false);
    preparePatientMouth();
    const index = ++connection.current;
    const voice: VoiceClient = new VoiceClient((next) => {
      if (client.current !== voice) return;
      setStatus(next);
      if (next === "idle") {
        client.current = null;
        idleWaiters.current.splice(0).forEach((resolve) => resolve());
        void saveElapsed();
      }
    }, (transcript) => {
      if (client.current !== voice) return;
      const entry: TranscriptEntry = { key: `${index}:${transcript.item_id}`, role: transcript.role,
        text: transcript.text, final: transcript.final, interrupted: transcript.interrupted, created_at: Date.now() / 1000 };
      setLive((previous) => {
        const at = previous.findIndex((e) => e.key === entry.key);
        return at < 0 ? [...previous, entry] : previous.map((e, i) => (i === at ? { ...entry, created_at: e.created_at } : e));
      });
    }, (message) => { if (client.current === voice) setError(message); }, audio.current, (event) => {
      if (client.current !== voice) return;
      setEmotion(event.emotion);
      setLive((previous) => [...previous, { key: `${index}:emotion:${event.decision_id}`, emotion: event.emotion, created_at: Date.now() / 1000 }]);
    }, (update) => { if (client.current === voice) recordDiagnostic(update); }, (stream) => {
      if (client.current !== voice) return;
      if (!stream) { stopPatientMouth(); return; }
      try {
        if (!mouthDriver.current) preparePatientMouth();
        mouthDriver.current?.attachStream(stream);
        setPatientAudioActive(!!mouthDriver.current);
      } catch { stopPatientMouth(); }
    });
    client.current = voice;
    void voice.start(key, consultation.id);
  }

  /** Stops the voice connection and waits until the final transcript has been saved. */
  function stopVoice(): Promise<void> {
    const voice = client.current;
    if (!voice) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 5000);
      idleWaiters.current.push(() => { clearTimeout(timer); resolve(); });
      voice.stop();
    });
  }

  async function continueLater() {
    setLeaving(true);
    await stopVoice();
    await saveElapsed();
    navigate(paths.home);
  }

  async function finish() {
    setLeaving(true);
    try {
      await stopVoice();
      await saveElapsed();
      await api.finish(consultation.id);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not finish the session.");
      setLeaving(false);
      setConfirmFinish(false);
    }
  }

  const main = view === "face" ? <FaceFigure talking={patientTalking} emotion={emotion} appearance={consultation.appearance} personaId={consultation.persona_id}
    speechOpening={patientOpening} speechActive={patientAudioActive} />
    : <BodyFigure onExamine={(id) => void examine(id)} permissions={permissions} disabled={!connected || performing || leaving} appearance={consultation.appearance} personaId={consultation.persona_id} />;
  const mini = view === "face" ? <BodyFigure appearance={consultation.appearance} personaId={consultation.persona_id} />
    : <FaceFigure closeUp talking={patientTalking} emotion={emotion} appearance={consultation.appearance} personaId={consultation.persona_id}
      speechOpening={patientOpening} speechActive={patientAudioActive} />;

  return (
    <div className="consult">
      <section className="stage" aria-label="Patient view">
        <div className="stage-top">
          <span className="stage-name">{consultation.persona_name}</span>
        </div>
        <div className="diagnostic-controls stage-referrals">
          <button type="button" className="button ghost" aria-expanded={showReferrals} onClick={() => setShowReferrals((value) => !value)}>
            Diagnosetools
          </button>
          {showReferrals && <div className="referral-list">
            {diagnosticActions.filter((action) => action.kind === "referral").map((action) =>
              <button key={action.id} type="button" className="button ghost"
                disabled={!permissions[action.id] || performing || leaving}
                title={permissions[action.id] ? `Perform ${action.label}` : "Ask the patient for permission first"}
                onClick={() => void examine(action.id)}>{action.label}</button>)}
          </div>}
        </div>

        <div className={`stage-main stage-${view}`}>{main}</div>
        <div className="stage-status">
          <div className={`emotion-badge emotion-${emotion ?? "unset"}`} role="status" aria-live="polite">
            {emotion ? <><span aria-hidden="true">{EMOTION_ICONS[emotion]}</span> {EMOTION_LABELS[emotion]}</> : "Assessing emotion …"}
          </div>
          <span className={`live-pill ${connected ? "on" : ""}`}>{connected ? "Live" : "Paused"}</span>
        </div>
        <PatientPreview face={view === "body"} onSwitch={() => setView(view === "face" ? "body" : "face")}
          label={view === "face" ? "Show full body view" : "Show face view"}>
          {mini}
        </PatientPreview>
        {finding && <DiagnosticGallery key={finding.id} event={finding} onClose={() => setFinding(null)} />}
      </section>

      <section className="chat" aria-label="Conversation">
        <header className="chat-head">
          <div>
            <a className="back" href={paths.home}>← Sessions</a>
          </div>
          <StatusBadge status={consultation.status} />
        </header>

        <div className="chat-log" role="log" aria-live="polite" aria-label="Transcript">
          {entries.length === 0 && (
            <div className="chat-empty">
              <p>Start the conversation and greet {firstName}.</p>
              <p className="muted">Speak English. You can interrupt the patient at any time.</p>
            </div>
          )}
          {entries.map((entry) => "type" in entry && entry.type === "diagnostic" ? (
            <DiagnosticCard key={entry.key} event={entry} onOpen={setFinding} />
          ) : "emotion" in entry ? (
            <p key={entry.key} className="emotion-notice">Emotion aktualisiert: {EMOTION_LABELS[entry.emotion]}</p>
          ) : (
            <article key={entry.key} className={`bubble ${entry.role === "user" ? "doctor" : "patient"}`}>
              <span className="bubble-who">{entry.role === "user" ? "You" : firstName}</span>
              <p>{entry.text || "…"}</p>
              {entry.interrupted && <span className="bubble-note">Interrupted</span>}
            </article>
          ))}
          <div ref={end} />
        </div>

        {error && (
          <p className="banner error" role="alert">
            {error}
            {missingKey && <button type="button" className="link-button" onClick={onOpenSettings}>Open settings</button>}
          </p>
        )}

        <footer className="chat-foot">
          <div className="voice-row">
            <button type="button" className={`mic ${connected ? "on" : ""}`} disabled={leaving || status === "stopping"}
              onClick={() => (running ? client.current?.stop() : start())}
              aria-label={running ? "Pause conversation" : "Start conversation"}>
              {running
                ? <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5v9M10.5 3.5v9" /></svg>
                : <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="1.5" width="5" height="8" rx="2.5" /><path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2" /></svg>}
            </button>
            <div className="voice-status">
              <strong>{status === "idle" ? (entries.length ? "Resume conversation" : "Start conversation") : voiceLabel[status]}</strong>
              <span className={`timer mono ${elapsed > TARGET_SECONDS ? "over" : ""}`}>
                {formatDuration(elapsed)} / {formatDuration(TARGET_SECONDS)}
              </span>
            </div>
          </div>
          {confirmFinish ? (
            <div className="actions confirm">
              <span>End the conversation and write your diagnosis?</span>
              <button type="button" className="button ghost" disabled={leaving} onClick={() => setConfirmFinish(false)}>Cancel</button>
              <button type="button" className="button primary" disabled={leaving} onClick={() => void finish()}>
                {leaving ? "Finishing …" : "Finish session"}
              </button>
            </div>
          ) : (
            <div className="actions">
              <button type="button" className="button ghost" disabled={leaving || performing} onClick={() => void continueLater()}>Continue later</button>
              <button type="button" className="button primary" disabled={leaving || performing} onClick={() => setConfirmFinish(true)}>Finish session</button>
            </div>
          )}
        </footer>
        <audio ref={audio} autoPlay hidden />
      </section>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Consultation, Evaluation } from "../api";
import EvaluationReport from "../components/EvaluationReport";
import { evaluateConsultation } from "../evaluation";
import { readApiKey } from "../voice/key-cookie";
import StatusBadge from "../components/StatusBadge";
import DiagnosticCard from "../components/DiagnosticCard";
import DiagnosticGallery from "../components/DiagnosticGallery";
import type { DiagnosticEvent } from "../diagnostics";
import { formatDate, formatDuration } from "../format";
import { navigate, paths } from "../router";
import { cleanSpeech } from "../speech";

type Props = { consultation: Consultation; onOpenSettings?: () => void };

/** Runs the evaluation once per submitted session and keeps the stored result afterwards. */
function EvaluationPanel({ consultation, onOpenSettings }: Props) {
  const [evaluation, setEvaluation] = useState<Evaluation | null>(consultation.evaluation ?? null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);

  async function evaluate() {
    const key = readApiKey();
    if (!key.trim()) { setError("Add your OpenAI API key in the settings to evaluate this session."); return; }
    setRunning(true);
    setError("");
    try { setEvaluation(await evaluateConsultation(consultation.id, key)); }
    catch (e) { setError(e instanceof Error ? e.message : "The evaluation failed."); }
    finally { setRunning(false); }
  }

  useEffect(() => {
    if (evaluation || started.current || !readApiKey().trim()) return;
    started.current = true;
    void evaluate();
  }, []);

  if (evaluation) return <EvaluationReport evaluation={evaluation} />;
  return (
    <section className="evaluation eval-pending" aria-live="polite">
      {running ? <>
        <span className="eval-spinner" aria-hidden="true" />
        <div><strong>Evaluating your consultation</strong><p className="muted">Checking findings, diagnosis and conduct. This takes a few seconds.</p></div>
      </> : <>
        <div>
          <strong>No evaluation yet</strong>
          <p className="muted">Grade this session: findings with difficulty and points, a timeline, and scores for conduct.</p>
          {error && <p className="banner error" role="alert">{error}
            {onOpenSettings && error.includes("API key") && <button type="button" className="link-button" onClick={onOpenSettings}>Open settings</button>}
          </p>}
        </div>
        <button type="button" className="button primary" onClick={() => void evaluate()}>Evaluate session</button>
      </>}
    </section>
  );
}

export default function DiagnosisView({ consultation, onOpenSettings }: Props) {
  const readOnly = consultation.status === "evaluation";
  const [diagnosis, setDiagnosis] = useState(consultation.diagnosis);
  const [nextSteps, setNextSteps] = useState(consultation.next_steps);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [finding, setFinding] = useState<DiagnosticEvent | null>(null);
  const firstName = consultation.persona_name.split(" ")[0];

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setConfirm(false);
    } finally { setBusy(false); }
  }

  const save = () => run(async () => {
    await api.update(consultation.id, { diagnosis, next_steps: nextSteps });
    setSavedAt(Date.now() / 1000);
  });
  const continueLater = () => run(async () => {
    await api.update(consultation.id, { diagnosis, next_steps: nextSteps });
    navigate(paths.home);
  });
  const submit = () => run(async () => {
    await api.submit(consultation.id, { diagnosis, next_steps: nextSteps });
    navigate(paths.home);
  });

  return (
    <div className="page wide">
      <a className="back" href={paths.home}>← Sessions</a>
      <div className="page-head row">
        <div>
          <p className="kicker">{readOnly ? "Submitted diagnosis" : "Diagnosis"}</p>
          <h1>{consultation.title}</h1>
          <p className="meta">Patient {consultation.persona_name}{consultation.doctor && <> · {consultation.doctor}</>}
            {" · "}<span className="mono">{formatDuration(consultation.elapsed_seconds)} min</span></p>
        </div>
        <StatusBadge status={consultation.status} />
      </div>

      {consultation.patient_left && (
        <p className="banner warn" role="status">
          <strong>{firstName} left the consultation early.</strong>
          {cleanSpeech(consultation.patient_left.reason) && <> Reason: {cleanSpeech(consultation.patient_left.reason)}</>}
        </p>
      )}

      {readOnly && <EvaluationPanel consultation={consultation} onOpenSettings={onOpenSettings} />}

      <div className="diagnosis-layout">
        <section className="record" aria-label="Diagnosis">
          {readOnly ? (
            <>
              <div className="record-field">
                <h2 className="field-label">Diagnosis</h2>
                <p className="record-text">{consultation.diagnosis}</p>
              </div>
              <div className="record-field">
                <h2 className="field-label">Recommended next steps</h2>
                <p className="record-text">{consultation.next_steps || <span className="muted">No next steps given.</span>}</p>
              </div>
              <p className="record-foot mono">
                Submitted {consultation.submitted_at ? formatDate(consultation.submitted_at) : ""}
              </p>
            </>
          ) : (
            <>
              <label className="field">
                <span className="field-label">Diagnosis</span>
                <span className="field-hint">What do you think {firstName} has? Add your reasoning or differentials if you like.</span>
                <textarea rows={6} value={diagnosis} maxLength={10000} onChange={(e) => { setDiagnosis(e.target.value); setSavedAt(null); }} />
              </label>
              <label className="field">
                <span className="field-label">Recommended next steps</span>
                <span className="field-hint">What would you recommend to the patient? Tests, treatment, follow up.</span>
                <textarea rows={6} value={nextSteps} maxLength={10000} onChange={(e) => { setNextSteps(e.target.value); setSavedAt(null); }} />
              </label>

              {error && <p className="banner error" role="alert">{error}</p>}

              {confirm ? (
                <div className="actions confirm">
                  <span>Submit? You cannot edit the diagnosis afterwards.</span>
                  <button type="button" className="button ghost" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
                  <button type="button" className="button primary" disabled={busy} onClick={() => void submit()}>
                    {busy ? "Submitting" : "Submit"}
                  </button>
                </div>
              ) : (
                <div className="actions">
                  <button type="button" className="button ghost" disabled={busy} onClick={() => void save()}>
                    {savedAt ? "Saved" : "Save draft"}
                  </button>
                  <span className="spacer" />
                  <button type="button" className="button ghost" disabled={busy} onClick={() => void continueLater()}>Continue later</button>
                  <button type="button" className="button primary" disabled={busy || !diagnosis.trim()}
                    onClick={() => setConfirm(true)}>Submit</button>
                </div>
              )}
            </>
          )}
        </section>

        <aside className="transcript-record" aria-label="Conversation record">
          <h2 className="field-label">Conversation record</h2>
          <div className="record-log">
            {consultation.transcript.length === 0 && <p className="muted">No conversation was recorded.</p>}
            {consultation.transcript.map((entry) => (
              <p key={entry.key} className={`record-line ${entry.role}`}>
                <span className="mono">{entry.role === "user" ? "Doctor" : firstName}</span>
                {cleanSpeech(entry.text)}
              </p>
            ))}
            {(consultation.diagnostic_events ?? []).map((event) =>
              <DiagnosticCard key={event.id} event={event} onOpen={setFinding} />)}
          </div>
        </aside>
      </div>
      {finding && <DiagnosticGallery key={finding.id} event={finding} onClose={() => setFinding(null)} standalone />}
    </div>
  );
}

import { useEffect, useState } from "react";
import { api } from "../api";
import type { ConsultationSummary } from "../api";
import StatusBadge from "../components/StatusBadge";
import { STATUS, formatDate, formatDuration } from "../format";
import { paths } from "../router";

export default function Home() {
  const [sessions, setSessions] = useState<ConsultationSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api.list()
      .then((list) => { if (active) setSessions(list); })
      .catch(() => { if (active) setError("Could not load your sessions. Is the backend running?"); });
    return () => { active = false; };
  }, []);

  return (
    <div className="page narrow">
      <div className="page-head">
        <p className="kicker">History taking · Training</p>
        <h1>Training sessions</h1>
        <p className="lede">Practise patient interviews with a virtual patient. Pick up an open session where you left it,
          or review a submitted one.</p>
      </div>

      <div className="session-list" role="list">
        <a className="session-row new-row" href={paths.new} role="listitem">
          <span className="new-icon" aria-hidden="true">
            <svg viewBox="0 0 16 16"><path d="M8 3v10M3 8h10" /></svg>
          </span>
          <span className="new-text">
            <strong>New session</strong>
            <span>Choose a patient and start a new consultation</span>
          </span>
          <Chevron />
        </a>

        {sessions && sessions.length > 0 && (
          <div className="session-columns" aria-hidden="true">
            <span>Session</span><span>Doctor</span><span>Last activity</span><span>Status</span><span />
          </div>
        )}

        {sessions?.map((s) => (
          <a key={s.id} className="session-row" href={paths.consultation(s.id)} role="listitem"
            aria-label={`${s.title}, ${STATUS[s.status].label}. ${STATUS[s.status].action}`}>
            <span className="cell-title">
              <strong>{s.title}</strong>
              <span>Patient: {s.persona_name}{s.elapsed_seconds > 0 && <> · {formatDuration(s.elapsed_seconds)} min</>}</span>
            </span>
            <span className="cell-doctor">{s.doctor || "—"}</span>
            <span className="cell-date mono">{formatDate(s.updated_at)}</span>
            <span className="cell-status"><StatusBadge status={s.status} /></span>
            <span className="cell-action">{STATUS[s.status].action}<Chevron /></span>
          </a>
        ))}

        {sessions?.length === 0 && <p className="list-empty">No sessions yet. Start your first consultation above.</p>}
        {!sessions && !error && <p className="list-empty">Loading sessions …</p>}
        {error && <p className="list-empty error-text" role="alert">{error}</p>}
      </div>
    </div>
  );
}

function Chevron() {
  return <svg className="chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>;
}

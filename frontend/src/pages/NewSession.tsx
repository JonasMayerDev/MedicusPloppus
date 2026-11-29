import { useEffect, useState } from "react";
import { api } from "../api";
import type { Persona } from "../api";
import { FaceFigure } from "../components/PatientFigure";
import { difficultyLabel, readDoctorName, saveDoctorName } from "../format";
import { navigate, paths } from "../router";

export default function NewSession() {
  const [personas, setPersonas] = useState<Persona[] | null>(null);
  const [title, setTitle] = useState("");
  const [doctor, setDoctor] = useState(readDoctorName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api.personas()
      .then((list) => { if (active) setPersonas(list); })
      .catch(() => { if (active) setError("Could not load patients. Is the backend running?"); });
    return () => { active = false; };
  }, []);

  async function choose(persona: Persona) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      saveDoctorName(doctor);
      const created = await api.create({ persona_id: persona.id, title, doctor });
      navigate(paths.consultation(created.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the session.");
      setBusy(false);
    }
  }

  return (
    <div className="page narrow">
      <a className="back" href={paths.home}>← Sessions</a>
      <div className="page-head">
        <p className="kicker">New session</p>
        <h1>Choose a patient</h1>
      </div>

      <div className="form-row">
        <label className="field">
          <span className="field-label">Session name</span>
          <input type="text" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)}
            placeholder="Consultation with …" />
        </label>
        <label className="field">
          <span className="field-label">Treating doctor</span>
          <input type="text" value={doctor} maxLength={120} onChange={(e) => setDoctor(e.target.value)} placeholder="Dr. Jane Doe" />
        </label>
      </div>

      {error && <p className="banner error" role="alert">{error}</p>}

      <div className="persona-grid">
        {personas?.map((p) => {
          const label = difficultyLabel(p.difficulty);
          return (
            <button key={p.id} type="button" className="persona-card" disabled={busy} onClick={() => void choose(p)}>
              <span className="persona-portrait"><FaceFigure appearance={p.appearance} personaId={p.id} /></span>
              <span className="persona-body">
                <span className="persona-name">{p.name}<span className="persona-age">{p.age} y</span></span>
                <span className="persona-summary">{p.summary}</span>
                <span className="difficulty" aria-label={`Difficulty ${label}, ${p.difficulty} of 5`}>
                  <span className="difficulty-scale" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= p.difficulty ? "on" : ""} />)}
                  </span>
                  <span className="mono">{label}</span>
                </span>
              </span>
              <span className="persona-cta">{busy ? "Creating …" : "Start session"}</span>
            </button>
          );
        })}
        {!personas && !error && <p className="list-empty">Loading patients …</p>}
      </div>
    </div>
  );
}

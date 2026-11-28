import type { Catalog, Disease, PatientSettings } from "./types";
import { estimateDifficulty } from "./difficulty";

const NEUTRAL = 50;

// Quick starting points; every slider can still be adjusted afterwards.
const PRESETS: { name: string; traits: Record<string, number> }[] = [
  { name: "Neutral", traits: {} },
  { name: "Cooperative", traits: { talkativeness: 60, trust: 90, anxiety: 40, focus: 30, openness: 80, literacy: 60, memory: 25, temper: 15, beliefs: 25 } },
  { name: "Anxious worrier", traits: { talkativeness: 70, trust: 60, anxiety: 90, reporting: 80, focus: 65, literacy: 40, beliefs: 75, humor: 25 } },
  { name: "Guarded downplayer", traits: { talkativeness: 15, trust: 20, anxiety: 35, reporting: 10, focus: 40, openness: 15, literacy: 40, memory: 60, temper: 60, beliefs: 60, humor: 75 } },
  { name: "Chatty rambler", traits: { talkativeness: 95, trust: 70, reporting: 65, focus: 95, openness: 80, literacy: 35, memory: 75, temper: 20, humor: 70 } },
];

export function defaultSettings(disease: Disease): PatientSettings {
  return { disease_id: disease.id, symptom_ids: disease.symptoms.map((s) => s.id), traits: {} };
}

type Props = {
  catalog: Catalog;
  settings: PatientSettings;
  onChange: (settings: PatientSettings) => void;
  locked: boolean;
};

export default function PatientSetup({ catalog, settings, onChange, locked }: Props) {
  const disease = catalog.diseases.find((d) => d.id === settings.disease_id) ?? catalog.diseases[0];
  const diseases = catalog.diseases.filter((d) => d.specialty === disease.specialty);
  const difficulty = estimateDifficulty(catalog, disease, settings);
  const value = (id: string) => settings.traits[id] ?? NEUTRAL;

  const selectDisease = (next: Disease) => onChange({ ...defaultSettings(next), traits: settings.traits });
  const selectSpecialty = (id: string) => {
    const first = [...catalog.diseases].filter((d) => d.specialty === id).sort((a, b) => a.difficulty - b.difficulty)[0];
    if (first) selectDisease(first);
  };
  const toggleSymptom = (id: string) => {
    const on = settings.symptom_ids.includes(id);
    if (on && settings.symptom_ids.length === 1) return; // at least one symptom stays
    const symptom_ids = on
      ? settings.symptom_ids.filter((s) => s !== id)
      : disease.symptoms.map((s) => s.id).filter((s) => s === id || settings.symptom_ids.includes(s));
    onChange({ ...settings, symptom_ids });
  };
  const setTrait = (id: string, next: number) => onChange({ ...settings, traits: { ...settings.traits, [id]: next } });

  return (
    <section className="setup" aria-label="Patient setup">
      <div className="setup-head">
        <div>
          <p className="eyebrow">PATIENT SETUP</p>
          <h2>{disease.patient.name}, {disease.patient.age}</h2>
          <p className="muted">{disease.patient.occupation} · {disease.patient.sex}</p>
        </div>
        <DifficultyMeter {...difficulty} />
      </div>

      <fieldset disabled={locked} className="setup-grid">
        <div className="setup-col">
          <h3>1 · Specialty</h3>
          <div className="segmented" role="radiogroup" aria-label="Specialty">
            {catalog.specialties.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={s.id === disease.specialty}
                className={s.id === disease.specialty ? "selected" : ""} onClick={() => selectSpecialty(s.id)}>
                {s.name}
              </button>
            ))}
          </div>

          <h3>2 · Condition</h3>
          <div className="disease-list" role="radiogroup" aria-label="Condition">
            {diseases.map((d) => (
              <label key={d.id} className={`disease ${d.id === disease.id ? "selected" : ""}`}>
                <input type="radio" name="disease" checked={d.id === disease.id} onChange={() => selectDisease(d)} />
                <span className="disease-name">{d.name}</span>
                <span className="dots" title={`Diagnostic difficulty ${d.difficulty}/5`} aria-label={`Diagnostic difficulty ${d.difficulty} of 5`}>
                  {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= d.difficulty ? "on" : ""} />)}
                </span>
                <span className="disease-summary">{d.summary}</span>
              </label>
            ))}
          </div>

          <h3>3 · Symptoms <span className="hint">{settings.symptom_ids.length}/{disease.symptoms.length} active</span></h3>
          <p className="muted small">All typical symptoms are active. Untick to remove one — the patient will then deny it.
            The character decides when and how much is revealed.</p>
          <ul className="symptoms">
            {disease.symptoms.map((s) => {
              const on = settings.symptom_ids.includes(s.id);
              return (
                <li key={s.id}>
                  <label className={on ? "" : "off"}>
                    <input type="checkbox" checked={on} onChange={() => toggleSymptom(s.id)}
                      disabled={on && settings.symptom_ids.length === 1} />
                    <span>{s.label}</span>
                    {s.chief && <em className="tag-chief">chief complaint</em>}
                    {s.key && <em className="tag-key">hallmark</em>}
                    {s.sensitive && <em className="tag-sensitive">sensitive</em>}
                  </label>
                </li>
              );
            })}
          </ul>
          {settings.symptom_ids.length < disease.symptoms.length && (
            <button type="button" className="link" onClick={() => onChange({ ...settings, symptom_ids: disease.symptoms.map((s) => s.id) })}>
              Restore all symptoms
            </button>
          )}
        </div>

        <div className="setup-col">
          <h3>4 · Character</h3>
          <div className="presets" aria-label="Character presets">
            {PRESETS.map((p) => (
              <button key={p.name} type="button" className="chip" onClick={() => onChange({ ...settings, traits: { ...p.traits } })}>
                {p.name}
              </button>
            ))}
          </div>
          <div className="traits">
            {catalog.traits.map((t) => {
              const v = value(t.id);
              return (
                <div key={t.id} className="trait" title={t.description}>
                  <span className={`pole ${v < 40 ? "active" : ""}`}>{t.left}</span>
                  <input type="range" min={0} max={100} step={5} value={v}
                    aria-label={`${t.left} versus ${t.right}`} aria-valuetext={describe(v, t.left, t.right)}
                    onChange={(e) => setTrait(t.id, Number(e.target.value))} />
                  <span className={`pole right ${v > 60 ? "active" : ""}`}>{t.right}</span>
                </div>
              );
            })}
          </div>
          <p className="muted small">Hover a slider for details. The middle is neutral; the further out, the stronger the trait.</p>
        </div>
      </fieldset>
    </section>
  );
}

function describe(value: number, left: string, right: string) {
  const distance = Math.abs(value - NEUTRAL);
  if (distance <= 10) return "Neutral";
  const strength = distance <= 25 ? "Slightly" : distance <= 40 ? "Clearly" : "Very";
  return `${strength} ${(value < NEUTRAL ? left : right).toLowerCase()}`;
}

function DifficultyMeter({ score, level, factors }: ReturnType<typeof estimateDifficulty>) {
  const top = factors.filter((f) => f.points >= 1).slice(0, 3);
  return (
    <div className={`difficulty ${level.toLowerCase()}`} role="status" aria-label={`Estimated difficulty: ${level}, ${score} of 100`}>
      <div className="difficulty-row">
        <span className="difficulty-label">Difficulty</span>
        <strong className="difficulty-level">{level}</strong>
        <span className="muted small">{score}/100</span>
      </div>
      <div className="meter" aria-hidden="true">
        <span className="zone easy" /><span className="zone medium" /><span className="zone hard" />
        <span className="marker" style={{ left: `${score}%` }} />
      </div>
      {top.length > 0 && (
        <p className="muted small">Main factors: {top.map((f) => `${f.label} (+${Math.round(f.points)})`).join(", ")}</p>
      )}
    </div>
  );
}

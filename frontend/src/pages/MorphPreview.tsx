import { useEffect, useState } from "react";
import { api, type Persona } from "../api";
import { FaceFigure } from "../components/PatientFigure";
import { EMOTION_LABELS } from "../voice/emotion";
import { EMOTIONS, type Emotion } from "../voice/protocol";

export default function MorphPreview() {
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [personaId, setPersonaId] = useState("mia-wagner");
  const [emotion, setEmotion] = useState<Emotion | null>(null);
  const [duration, setDuration] = useState(700);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const persona = personas.find(p => p.id === personaId) ?? personas[0];
  const options: (Emotion | null)[] = [null, ...EMOTIONS.filter(e => !!persona?.appearance?.emotions[e])];

  useEffect(() => {
    let active = true;
    void api.personas().then(list => { if (active) setPersonas(list); })
      .catch(() => { if (active) setError("Patientenbilder konnten nicht geladen werden."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setEmotion(previous => options[(options.indexOf(previous) + 1) % options.length]);
    }, Math.max(1800, duration + 800));
    return () => window.clearInterval(timer);
  }, [playing, duration, persona]);

  return <div className="page morph-preview">
    <a className="back" href="#/">← Sessions</a>
    <h1>Emotionsübergänge testen</h1>
    <p>Eine Emotion anklicken oder die Bilder automatisch durchlaufen lassen.</p>
    <p><a href="#/speech-preview">Sprechbewegung mit Mikrofon oder Audiodatei testen →</a></p>
    {error && <p className="banner error" role="alert">{error}</p>}
    <div className="morph-preview-layout">
      <div className="stage morph-preview-stage">
        {persona && <FaceFigure appearance={persona.appearance} personaId={persona.id} emotion={emotion} morphDuration={duration} />}
      </div>
      <div className="morph-preview-controls">
        <label className="field">Patient
          <select value={persona?.id ?? ""} onChange={event => {
            setPersonaId(event.target.value); setEmotion(null); setPlaying(false);
          }}>
            {personas.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">Übergang: {duration === 0 ? "sofort" : `${duration} ms`}
          <input type="range" min="0" max="1600" step="100" value={duration}
            onChange={event => setDuration(Number(event.target.value))} />
        </label>
        <button className="button ghost" type="button" onClick={() => setPlaying(value => !value)}>
          {playing ? "Durchlauf stoppen" : "Alle Emotionen durchlaufen"}
        </button>
        <div className="morph-preview-emotions">
          {options.map(value => <button key={value ?? "default"} type="button" className="button ghost"
            aria-pressed={emotion === value} onClick={() => { setEmotion(value); setPlaying(false); }}>
            {value ? EMOTION_LABELS[value] : "Original"}
          </button>)}
        </div>
        {!persona?.appearance?.morphs?.face && persona && <p>Für diesen Patienten sind noch keine Morphing-Merkmale hinterlegt.</p>}
        <p role="status">{emotion ? EMOTION_LABELS[emotion] : "Original"}</p>
      </div>
    </div>
  </div>;
}

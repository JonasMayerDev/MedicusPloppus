import { useEffect, useRef, useState } from "react";
import { VoiceClient } from "./voice/client.js";
import { readApiKey, saveApiKey } from "./voice/key-cookie.js";
import type { Transcript, VoiceStatus } from "./voice/protocol";
import PatientSetup, { defaultSettings } from "./patient/PatientSetup";
import type { Catalog, PatientSettings } from "./patient/types";

const labels: Record<VoiceStatus, string> = {
  idle: "Ready for a consultation", connecting: "Connecting …",
  listening: "Voice mode active", speaking: "You are speaking …", stopping: "Ending consultation …",
};

export default function App() {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [transcripts, setTranscripts] = useState<Transcript[]>([]);
  const [error, setError] = useState("");
  const [apiKey, setApiKey] = useState(readApiKey);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [settings, setSettings] = useState<PatientSettings | null>(null);
  const client = useRef<VoiceClient | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const busy = useRef(false);
  const end = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const cleanup = () => { client.current?.stop(); client.current?.dispose(); };
    window.addEventListener("pagehide", cleanup);
    return () => { window.removeEventListener("pagehide", cleanup); cleanup(); };
  }, []);
  useEffect(() => {
    let active = true;
    fetch("/api/patient/catalog", { credentials: "omit" })
      .then((response) => { if (!response.ok) throw new Error(); return response.json() as Promise<Catalog>; })
      .then((data) => {
        if (!active) return;
        setCatalog(data);
        setSettings(defaultSettings(data.diseases[0]));
      })
      .catch(() => { if (active) setError("Could not load the patient catalog. Is the backend running?"); });
    return () => { active = false; };
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [transcripts]);

  const disease = catalog?.diseases.find((d) => d.id === settings?.disease_id);
  const patientName = disease?.patient.name.split(" ")[0] ?? "Patient";

  function start() {
    if (busy.current || !audio.current || !settings) return;
    if (!apiKey.trim()) { setError("Please enter an OpenAI API key."); return; }
    saveApiKey(apiKey);
    busy.current = true;
    setError("");
    setTranscripts([]);
    const voice = new VoiceClient((next) => {
      if (client.current !== voice) return;
      setStatus(next);
      if (next === "idle") busy.current = false;
    }, (event) => {
      if (client.current !== voice) return;
      setTranscripts((previous) => {
        const index = previous.findIndex((entry) => entry.item_id === event.item_id);
        if (index < 0) return [...previous, event];
        return previous.map((entry, i) => i === index ? event : entry);
      });
    }, (message) => { if (client.current === voice) setError(message); }, audio.current);
    client.current = voice;
    void voice.start(apiKey, settings);
  }

  return (
    <main>
      <header><span className="brand">Medicus Ploppus</span><span className="tag">hackaTUM · Avelios</span></header>
      <section className="intro">
        <p className="eyebrow">PRACTISE HISTORY TAKING</p>
        <h1>Every consultation starts<br />with listening.</h1>
        <p>Configure your virtual patient below, then start the consultation and ask your first question in English.
          You can follow up or interrupt at any time.</p>
      </section>

      {catalog && settings && (
        <PatientSetup catalog={catalog} settings={settings} onChange={setSettings} locked={status !== "idle"} />
      )}

      <section className="conversation" aria-label="Voice consultation">
        <div className="connection-options">
          <label htmlFor="custom-key">OpenAI API key</label>
          <input id="custom-key" type="password" autoComplete="off" spellCheck={false}
            value={apiKey} onChange={(event) => setApiKey(event.target.value)}
            disabled={status !== "idle"} placeholder="sk-…" />
          <p>The key is stored in a browser cookie for 30 days when you start. Patient and model are configured by the backend.</p>
          <button type="button" disabled={status !== "idle"} onClick={() => { setApiKey(""); saveApiKey(""); }}>Delete saved key</button>
        </div>
        <div className="controls">
          <div><span className={`dot ${status !== "idle" ? "active" : ""}`} /><span role="status">{labels[status]}</span></div>
          <button disabled={status === "stopping" || (status === "idle" && !settings)}
            onClick={status === "idle" ? start : () => client.current?.stop()}>
            {status === "idle" ? `Start consultation with ${patientName}` : status === "stopping" ? "Ending …" : "End consultation"}
          </button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <audio className="voice-audio" ref={audio} autoPlay controls aria-label="Patient audio" />
        <div className="transcript" role="log" aria-label="Live transcript" aria-live="polite" aria-relevant="additions text">
          {transcripts.length === 0 && <div className="empty"><span>Live transcript</span><p>Your conversation will appear here.</p></div>}
          {transcripts.map((entry) => <article key={entry.item_id} className={`message ${entry.role}`}>
            <span className="speaker">{entry.role === "user" ? "You" : `${patientName} · Patient`}</span>
            <p>{entry.text || "…"}</p>
            {entry.interrupted && <small>Interrupted · transcript may contain parts that were not heard</small>}
            {!entry.final && entry.text && <small>Transcribing …</small>}
          </article>)}
          <div ref={end} />
        </div>
      </section>
      <footer>Direct WebRTC audio · transcripts are synced with the backend</footer>
    </main>
  );
}

import { useEffect, useRef, useState } from "react";
import { VoiceClient } from "./voice/client.js";
import { readApiKey, saveApiKey } from "./voice/key-cookie.js";
import type { Transcript, VoiceStatus } from "./voice/protocol";

const labels: Record<VoiceStatus, string> = {
  idle: "Bereit für ein Gespräch", connecting: "Verbindung wird aufgebaut …",
  listening: "Voice Mode aktiv", speaking: "Du sprichst …", stopping: "Gespräch wird beendet …",
};

export default function App() {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [transcripts, setTranscripts] = useState<Transcript[]>([]);
  const [error, setError] = useState("");
  const [apiKey, setApiKey] = useState(readApiKey);
  const client = useRef<VoiceClient | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const busy = useRef(false);
  const end = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const cleanup = () => { client.current?.stop(); client.current?.dispose(); };
    window.addEventListener("pagehide", cleanup);
    return () => { window.removeEventListener("pagehide", cleanup); cleanup(); };
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [transcripts]);

  function start() {
    if (busy.current || !audio.current) return;
    if (!apiKey.trim()) { setError("Bitte einen OpenAI API-Key eingeben."); return; }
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
    void voice.start(apiKey);
  }

  return (
    <main>
      <header><span className="brand">Medicus Ploppus</span><span className="tag">hackaTUM · Avelios</span></header>
      <section className="intro">
        <p className="eyebrow">ANAMNESE ÜBEN</p>
        <h1>Ein Gespräch beginnt<br />mit Zuhören.</h1>
        <p>Sprich mit Alex, deinem virtuellen Patienten. Stelle deine erste Frage auf Englisch — du kannst jederzeit nachfragen oder unterbrechen.</p>
      </section>
      <section className="conversation" aria-label="Voice-Gespräch">
        <div className="connection-options">
          <label htmlFor="custom-key">OpenAI API-Key</label>
          <input id="custom-key" type="password" autoComplete="off" spellCheck={false}
            value={apiKey} onChange={(event) => setApiKey(event.target.value)}
            disabled={status !== "idle"} placeholder="sk-…" />
          <p>Der Key wird beim Start für 30 Tage in einem Browser-Cookie gespeichert. Patient und Modell werden vom Backend konfiguriert.</p>
          <button type="button" disabled={status !== "idle"} onClick={() => { setApiKey(""); saveApiKey(""); }}>Gespeicherten Key löschen</button>
        </div>
        <div className="controls">
          <div><span className={`dot ${status !== "idle" ? "active" : ""}`} /><span role="status">{labels[status]}</span></div>
          <button disabled={status === "stopping"} onClick={status === "idle" ? start : () => client.current?.stop()}>
            {status === "idle" ? "Voice Mode starten" : status === "stopping" ? "Wird beendet …" : "Voice Mode stoppen"}
          </button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <audio className="voice-audio" ref={audio} autoPlay controls aria-label="Patienten-Audio" />
        <div className="transcript" role="log" aria-label="Live-Transkript" aria-live="polite" aria-relevant="additions text">
          {transcripts.length === 0 && <div className="empty"><span>Live-Transkript</span><p>Dein Gespräch erscheint hier.</p></div>}
          {transcripts.map((entry) => <article key={entry.item_id} className={`message ${entry.role}`}>
            <span className="speaker">{entry.role === "user" ? "Du" : "Alex · Patient"}</span>
            <p>{entry.text || "…"}</p>
            {entry.interrupted && <small>Unterbrochen · Transkript kann ungehörte Passagen enthalten</small>}
            {!entry.final && entry.text && <small>Wird transkribiert …</small>}
          </article>)}
          <div ref={end} />
        </div>
      </section>
      <footer>Direktes WebRTC-Audio · Transkripte werden mit dem Backend synchronisiert</footer>
    </main>
  );
}

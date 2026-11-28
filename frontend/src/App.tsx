import { useEffect, useRef, useState } from "react";
import { VoiceClient, type VoiceStatus } from "./voice/client";
import type { Transcript } from "./voice/protocol";

const labels: Record<VoiceStatus, string> = {
  idle: "Bereit für ein Gespräch", connecting: "Verbindung wird aufgebaut …",
  listening: "Voice Mode aktiv", speaking: "Du sprichst …",
};

export default function App() {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [transcripts, setTranscripts] = useState<Transcript[]>([]);
  const [error, setError] = useState("");
  const client = useRef<VoiceClient | null>(null);
  const end = useRef<HTMLDivElement | null>(null);
  useEffect(() => () => client.current?.stop(), []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [transcripts]);

  function start() {
    setError("");
    setTranscripts([]);
    const voice = new VoiceClient(setStatus, (event) => {
      if (event.type !== "transcript") return;
      setTranscripts((previous) => {
        const index = previous.findIndex((entry) => entry.item_id === event.item_id);
        if (index < 0) return [...previous, event];
        return previous.map((entry, i) => i === index ? event : entry);
      });
    }, setError);
    client.current = voice;
    void voice.start();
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
        <div className="controls">
          <div><span className={`dot ${status !== "idle" ? "active" : ""}`} /><span role="status">{labels[status]}</span></div>
          <button onClick={status === "idle" ? start : () => client.current?.stop()}>
            {status === "idle" ? "Voice Mode starten" : "Voice Mode stoppen"}
          </button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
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
      <footer>Voice-Prototyp · Mikrofon wird beim Stoppen freigegeben</footer>
    </main>
  );
}

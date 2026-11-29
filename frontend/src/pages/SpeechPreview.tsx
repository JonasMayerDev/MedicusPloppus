import { useEffect, useRef, useState } from "react";
import { api, type Persona } from "../api";
import SpeechPortrait, { type SpeechRenderStatus } from "../components/SpeechPortrait";
import { AudioMouthDriver, type MouthLevel } from "../voice/audioMouth.js";

type Mode = "idle" | "starting" | "microphone" | "file";
const SILENCE: MouthLevel = { opening: 0, rms: 0 };

export default function SpeechPreview() {
  const [persona, setPersona] = useState<Persona>();
  const [loaded, setLoaded] = useState(false);
  const [renderStatus, setRenderStatus] = useState<SpeechRenderStatus>("loading");
  const [mode, setMode] = useState<Mode>("idle");
  const [sensitivity, setSensitivity] = useState(1);
  const [floor, setFloor] = useState(.012);
  const [manual, setManual] = useState(0);
  const [level, setLevel] = useState<MouthLevel>(SILENCE);
  const [file, setFile] = useState<File>();
  const [error, setError] = useState("");
  const opening = useRef(0);
  const driver = useRef<AudioMouthDriver | null>(null);
  const microphone = useRef<MediaStream | null>(null);
  const operation = useRef(0);
  const lastMeter = useRef(0);
  const running = mode !== "idle";
  const active = mode === "microphone" || mode === "file";
  const appearance = persona?.appearance;
  const closed = appearance?.emotions.nervous;
  const closedMesh = appearance?.morphs?.nervous;
  const opened = appearance?.speech?.nervous;
  const assets = closed && closedMesh && opened
    ? { closed, closedMesh, open: opened.image, openMesh: opened.morph } : null;
  const ready = !!assets && renderStatus === "ready";

  function stop(updateUI = true) {
    operation.current++;
    const previous = driver.current;
    driver.current = null;
    previous?.dispose();
    microphone.current?.getTracks().forEach(track => track.stop());
    microphone.current = null;
    opening.current = 0;
    if (updateUI) { setMode("idle"); setLevel(SILENCE); setManual(0); }
  }

  useEffect(() => {
    let cancelled = false;
    void api.personas().then(list => {
      if (cancelled) return;
      setPersona(list.find(p => p.id === "mia-wagner"));
      setLoaded(true);
    }).catch(() => { if (!cancelled) { setLoaded(true); setError("Patientenbilder konnten nicht geladen werden."); } });
    return () => { cancelled = true; stop(false); };
  }, []);

  useEffect(() => { driver.current?.setOptions({ floor, sensitivity }); }, [floor, sensitivity]);
  useEffect(() => { if (renderStatus === "error") stop(); }, [renderStatus]);

  function begin() {
    stop();
    setError("");
    if (typeof AudioContext === "undefined") throw new Error("Dieser Browser unterstützt Web Audio nicht.");
    const next = new AudioMouthDriver(value => {
      if (driver.current !== next) return;
      opening.current = value.opening;
      const now = performance.now();
      if (now - lastMeter.current >= 80) { lastMeter.current = now; setLevel(value); }
    }, { floor, sensitivity });
    driver.current = next;
    setMode("starting");
    return { next, token: operation.current };
  }

  function fail(reason: unknown) {
    stop();
    if (reason instanceof DOMException && reason.name === "NotAllowedError") setError("Mikrofonzugriff wurde nicht erlaubt.");
    else if (reason instanceof DOMException && reason.name === "NotFoundError") setError("Kein Mikrofon gefunden.");
    else setError(reason instanceof Error ? reason.message : "Audio konnte nicht gestartet werden.");
  }

  async function startMicrophone() {
    let token: number | undefined;
    try {
      const started = begin(); token = started.token;
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Mikrofonzugriff benötigt localhost oder HTTPS.");
      await started.next.resume();
      if (operation.current !== token) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (operation.current !== token) { stream.getTracks().forEach(track => track.stop()); return; }
      microphone.current = stream;
      stream.getAudioTracks().forEach(track => track.addEventListener("ended", () => {
        if (operation.current === token) stop();
      }, { once: true }));
      started.next.attachStream(stream);
      setMode("microphone");
    } catch (reason) { if (token === undefined || operation.current === token) fail(reason); }
  }

  async function startFile() {
    if (!file) return;
    let token: number | undefined;
    try {
      const started = begin(); token = started.token;
      await started.next.resume();
      if (operation.current !== token) return;
      const data = await file.arrayBuffer();
      if (operation.current !== token) return;
      await started.next.playFile(data, () => { if (operation.current === token) stop(); });
      if (operation.current === token && driver.current === started.next) setMode("file");
    } catch (reason) { if (token === undefined || operation.current === token) fail(reason); }
  }

  return <div className="page morph-preview">
    <a className="back" href="#/morph-preview">← Emotionsübergänge</a>
    <h1>Sprechbewegung testen</h1>
    <p>Mia · Nervös. Ins Mikrofon sprechen oder eine Sprachaufnahme abspielen.</p>
    <p>Das Gesicht bewegt sich beim Sprechen mit. Haare und Kleidung bleiben stehen.</p>
    {error && <p className="banner error" role="alert">{error}</p>}
    {loaded && !assets && <p className="banner error" role="alert">Für „nervous“ fehlen das Mundbild oder passende Morphing-Merkmale.</p>}
    {renderStatus === "error" && <p className="banner error" role="alert">Der Mund-Morph konnte nicht geladen werden. Bitte Bilddateien, Merkmale und WebGL prüfen.</p>}
    <div className="morph-preview-layout">
      <div className="stage morph-preview-stage speech-preview-stage">
        {assets && <SpeechPortrait assets={assets} opening={opening} active={active} manual={manual} onStatus={setRenderStatus} />}
      </div>
      <div className="morph-preview-controls">
        <div className="speech-preview-actions">
          <button type="button" className="button" disabled={!ready || running} onClick={() => void startMicrophone()}>Mikrofon starten</button>
          <button type="button" className="button ghost" disabled={!running} onClick={() => stop()}>Stoppen</button>
        </div>
        <label className="field">Sprachaufnahme
          <input type="file" accept="audio/*" disabled={running} onChange={event => setFile(event.target.files?.[0])} />
        </label>
        <button type="button" className="button ghost" disabled={!ready || !file || running} onClick={() => void startFile()}>Audiodatei abspielen</button>
        <label className="field">Empfindlichkeit: {sensitivity.toFixed(1)}×
          <input type="range" min="0.3" max="4" step="0.1" value={sensitivity} onChange={event => setSensitivity(Number(event.target.value))} />
        </label>
        <label className="field">Rauschschwelle: {Math.round(floor * 1000) / 10}%
          <input type="range" min="0" max="0.08" step="0.001" value={floor} onChange={event => setFloor(Number(event.target.value))} />
        </label>
        <label className="field">Mundöffnung: {Math.round((active ? level.opening : manual) * 100)}%
          <meter min="0" max="1" value={active ? level.opening : manual} />
        </label>
        <label className="field">Audiopegel
          <meter min="0" max="0.25" value={Math.min(.25, level.rms)} />
        </label>
        <label className="field">Mund manuell öffnen
          <input type="range" min="0" max="1" step="0.01" value={manual} disabled={!ready || running}
            onChange={event => { const value = Number(event.target.value); opening.current = value; setManual(value); }} />
        </label>
        <p role="status">{mode === "starting" ? "Audio wird gestartet …" : mode === "microphone" ? "Mikrofon aktiv" : mode === "file" ? "Audiodatei läuft" : ready ? "Bereit" : "Bilder werden geladen …"}</p>
        <p className="muted">Die Öffnung folgt dem Audiopegel; einzelne Sprachlaute werden noch nicht unterschieden. Bei Stille schließt sich der Mund.</p>
      </div>
    </div>
  </div>;
}

// Standalone browser diagnostic. No backend, SDK, storage, or PCM processing.
export const DEFAULT_CONFIG = {
  session: {
    store: false,
    model: "gpt-live-1.1",
    instructions: "Speak as if you can barely contain your excitement. Speed up as you go, and let your voice light up when you hear a detail you love.\n\nDelegate calculations and questions that need reasoning to the backend.",
    audio: { output: { voice: "stone" } },
    delegation: {
      type: "responses",
      responses: {
        max_output_tokens: 512,
        instructions: "Reason through the question and return a concise answer for the spoken conversation.",
        tools: [],
        model: "gpt-6-luna",
      },
    },
    client: {
      data_channel: {
        allowed_client_events: ["session.close"],
        allowed_server_events: [
          { type: "session.started" }, { type: "session.closed" }, { type: "error" },
        ],
      },
    },
  },
};

export function sessionConfig(config) {
  const session = JSON.parse(JSON.stringify(config.session ?? config));
  if (!session || typeof session !== "object" || Array.isArray(session) || !session.model) {
    throw new Error("Die Konfiguration benötigt session.model.");
  }
  // WebRTC negotiates audio through SDP, rather than a PCM format setting.
  if (session.audio) delete session.audio.format;
  session.client ??= {};
  session.client.data_channel ??= {};
  const channel = session.client.data_channel;
  if (Array.isArray(channel.allowed_client_events) && !channel.allowed_client_events.includes("session.close")) {
    channel.allowed_client_events.push("session.close");
  }
  if (Array.isArray(channel.allowed_server_events)) {
    for (const type of ["session.started", "session.closed", "error", "session.input_transcript.delta", "session.output_transcript.delta"]) {
      if (!channel.allowed_server_events.some((event) => event.type === type)) channel.allowed_server_events.push({ type });
    }
    for (const response_event of ["response.failed", "response.completed"]) {
      if (!channel.allowed_server_events.some((event) => event.type === "response.event" && event.response_event === response_event)) {
        channel.allowed_server_events.push({ type: "response.event", response_event });
      }
    }
  }
  return session;
}

export class DirectLive {
  constructor(audio, callbacks = {}) {
    this.audio = audio;
    this.callbacks = callbacks;
    this.peer = null;
    this.channel = null;
    this.microphone = null;
    this.abort = new AbortController();
    this.ready = false;
    this.stopping = false;
    this.disposed = false;
    this.waiting = new Set();
  }

  status(message) { this.callbacks.status?.(message); }
  log(message) { this.callbacks.log?.(message); }

  fail(message) {
    if (this.disposed) return;
    this.status("Verbindung fehlgeschlagen oder beendet.");
    this.callbacks.error?.(message);
    this.dispose();
  }

  async start(apiKey, config) {
    try {
      const session = sessionConfig(config);
      if (!apiKey.trim()) throw new Error("Bitte einen API-Key eingeben.");
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Mikrofonzugriff benötigt localhost oder HTTPS.");
      this.status("Mikrofon freigeben …");
      const peer = new RTCPeerConnection();
      this.peer = peer;
      peer.ontrack = ({ track, streams }) => {
        if (this.disposed || this.stopping) return;
        this.audio.srcObject = streams[0] ?? new MediaStream([track]);
        this.audio.play().catch(() => this.log("Autoplay blockiert: bitte im Audio-Player auf Play klicken."));
      };
      peer.onconnectionstatechange = () => {
        if (this.disposed) return;
        this.log(`WebRTC: ${peer.connectionState}`);
        if (peer.connectionState === "failed") this.fail("WebRTC-Verbindung fehlgeschlagen.");
        if (peer.connectionState === "disconnected") {
          clearTimeout(this.disconnectTimer);
          this.disconnectTimer = setTimeout(() => {
            if (!this.disposed && peer.connectionState === "disconnected") this.fail("WebRTC-Verbindung unterbrochen.");
          }, 5000);
        }
      };
      const microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (this.disposed) {
        microphone.getTracks().forEach((track) => track.stop());
        return;
      }
      this.microphone = microphone;
      for (const track of microphone.getAudioTracks()) {
        track.onended = () => { if (!this.stopping) this.fail("Mikrofon wurde beendet."); };
        peer.addTrack(track, microphone);
      }
      const channel = peer.createDataChannel("oai-events");
      this.channel = channel;
      channel.onmessage = ({ data }) => {
        if (this.disposed) return;
        try { this.event(JSON.parse(data)); }
        catch { this.fail("Ungültiges OpenAI-Ereignis empfangen."); }
      };
      channel.onclose = () => {
        if (!this.disposed) this.fail("Datenkanal vor session.closed geschlossen.");
      };
      channel.onerror = () => this.fail("Fehler im WebRTC-Datenkanal.");
      this.status("WebRTC-Angebot erstellen …");
      await peer.setLocalDescription(await peer.createOffer());
      if (this.disposed) return;
      await this.waitForIce(peer);
      if (this.disposed) return;
      const sdp = peer.localDescription?.sdp;
      if (!sdp) throw new Error("Kein SDP-Angebot vorhanden.");
      this.status("Session direkt bei OpenAI anlegen …");
      this.connectTimer = setTimeout(() => this.fail("Zeitüberschreitung beim Verbindungsaufbau."), 30000);
      const response = await fetch("https://api.openai.com/v1/live/sessions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${apiKey.trim()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ session, transport: { type: "webrtc", sdp } }),
        signal: this.abort.signal,
        credentials: "omit",
      });
      if (this.disposed) return;
      if (!response.ok) throw new Error(`OpenAI HTTP ${response.status}. API-Key, Modellzugriff und Konfiguration prüfen.`);
      const result = await response.json();
      if (this.disposed) return;
      if (!result.transport?.sdp) throw new Error("OpenAI hat keine SDP-Antwort geliefert.");
      this.log(`OpenAI HTTP ${response.status}: Session angelegt`);
      await peer.setRemoteDescription({ type: "answer", sdp: result.transport.sdp });
      // POST already started the session; never send session.start here.
    } catch (error) {
      if (this.disposed) return;
      this.fail(error instanceof TypeError
        ? "Direkter OpenAI-Aufruf fehlgeschlagen (Netzwerk oder CORS). Details im Browser-Netzwerktab prüfen. Es wird kein lokaler Proxy verwendet."
        : error.message ?? "Verbindungsaufbau fehlgeschlagen.");
    }
  }

  waitForIce(peer) {
    if (peer.iceGatheringState === "complete") return Promise.resolve();
    return new Promise((resolve, reject) => {
      const finish = (error) => {
        clearTimeout(timer);
        peer.removeEventListener("icegatheringstatechange", check);
        this.waiting.delete(cancel);
        error ? reject(error) : resolve();
      };
      const check = () => { if (peer.iceGatheringState === "complete") finish(); };
      const cancel = () => finish(new Error("Verbindungsaufbau beendet."));
      const timer = setTimeout(() => finish(new Error("ICE-Kandidatensuche hat zu lange gedauert.")), 10000);
      this.waiting.add(cancel);
      peer.addEventListener("icegatheringstatechange", check);
      check();
    });
  }

  event(event) {
    this.log(event.type);
    if (event.type === "session.started") {
      clearTimeout(this.connectTimer);
      this.ready = true;
      this.status("Verbunden · sprich los.");
    } else if (event.type === "session.closed") {
      this.status("Session beendet.");
      this.dispose();
    } else if (event.type === "session.input_transcript.delta") {
      this.callbacks.transcript?.("user", event.delta);
    } else if (event.type === "session.output_transcript.delta") {
      this.callbacks.transcript?.("assistant", event.delta);
    } else if (event.type === "error" ||
               (event.type === "response.event" && event.event?.type === "response.failed")) {
      this.fail("OpenAI meldet einen Session- oder Reasoning-Fehler. API-Key und Modellzugriff prüfen.");
    }
  }

  stop() {
    if (this.disposed || this.stopping) return;
    this.stopping = true;
    // Release local audio immediately, but allow the terminal event to arrive.
    this.releaseAudio();
    if (this.ready && this.channel?.readyState === "open") {
      this.status("Session wird beendet …");
      this.closeTimer = setTimeout(() => {
        this.log("Kein session.closed nach 3 Sekunden; lokale Verbindung wird geschlossen.");
        this.status("Lokal beendet; Session-Abschluss unbestätigt.");
        this.dispose();
      }, 3000);
      try { this.channel.send(JSON.stringify({ type: "session.close" })); }
      catch { this.dispose(); }
    } else {
      this.status("Verbindungsaufbau beendet.");
      this.dispose();
    }
  }

  releaseAudio() {
    this.microphone?.getTracks().forEach((track) => { track.onended = null; track.stop(); });
    this.microphone = null;
    this.audio.pause();
    this.audio.srcObject = null;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.connectTimer);
    clearTimeout(this.closeTimer);
    clearTimeout(this.disconnectTimer);
    this.abort.abort();
    for (const cancel of this.waiting) cancel();
    this.releaseAudio();
    this.channel?.close();
    this.peer?.close();
    this.channel = null;
    this.peer = null;
    this.callbacks.finished?.();
  }
}

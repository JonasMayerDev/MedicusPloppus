import { TranscriptNormalizer } from "./normalize.js";

// Native WebRTC audio only. Backend traffic is configuration and transcripts.
export class VoiceClient {
  constructor(onStatus, onTranscript, onError, audio) {
    Object.assign(this, { onStatus, onTranscript, onError, audio });
    this.abort = new AbortController();
    this.closed = false;
    this.stopping = false;
    this.ready = false;
    this.pending = new Map();
    this.delivery = Promise.resolve();
  }

  async start(apiKey = "") {
    this.onStatus("connecting");
    try {
      if (!apiKey.trim()) throw new Error("Bitte einen OpenAI API-Key eingeben.");
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Mikrofonzugriff benötigt localhost oder HTTPS.");
      const peer = new RTCPeerConnection();
      this.peer = peer;
      peer.ontrack = ({ track, streams }) => {
        if (this.closed || this.stopping) return;
        this.audio.srcObject = streams[0] ?? new MediaStream([track]);
        this.audio.play().catch(() => this.onError("Bitte im Audio-Player auf Play klicken, um den Patienten zu hören."));
      };
      peer.onconnectionstatechange = () => {
        if (this.closed) return;
        if (peer.connectionState === "failed") this.fail("WebRTC-Verbindung fehlgeschlagen.");
        if (peer.connectionState === "disconnected") {
          clearTimeout(this.disconnectTimer);
          this.disconnectTimer = setTimeout(() => {
            if (!this.closed && peer.connectionState === "disconnected") this.fail("WebRTC-Verbindung unterbrochen.");
          }, 5000);
        }
      };
      const microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (this.closed) { microphone.getTracks().forEach((track) => track.stop()); return; }
      this.microphone = microphone;
      for (const track of microphone.getAudioTracks()) {
        track.onended = () => { if (!this.stopping) this.fail("Der Mikrofonzugriff wurde beendet."); };
        peer.addTrack(track, microphone);
      }
      const channel = peer.createDataChannel("oai-events");
      this.channel = channel;
      channel.onmessage = ({ data }) => {
        if (this.closed) return;
        try { this.event(JSON.parse(data)); } catch { this.fail("Ungültiges Provider-Ereignis empfangen."); }
      };
      channel.onerror = () => this.fail("WebRTC-Datenkanal fehlgeschlagen.");
      channel.onclose = () => { if (!this.closed) this.fail("Die Voice-Verbindung wurde beendet."); };
      await peer.setLocalDescription(await peer.createOffer());
      if (this.closed) return;
      await this.waitForIce(peer);
      if (this.closed) return;
      this.connectTimer = setTimeout(() => this.fail("Zeitüberschreitung beim Verbindungsaufbau."), 35000);
      const response = await fetch("/api/voice/sessions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: "{}", signal: this.abort.signal, credentials: "omit",
      });
      if (this.closed) return;
      this.plan = await this.json(response, "Backend-Session konnte nicht erstellt werden");
      this.normalizer = new TranscriptNormalizer(this.plan.provider);
      if (this.closed) { void this.flush(true); return; }
      const sdp = peer.localDescription?.sdp;
      if (!sdp) throw new Error("Kein WebRTC-Angebot vorhanden.");
      const connection = this.plan.connection;
      let answer;
      {
        const headers = { Authorization: `Bearer ${apiKey.trim()}` };
        let body;
        if (connection.type === "live_direct") {
          headers["Content-Type"] = "application/json";
          body = JSON.stringify({ session: connection.session, transport: { type: "webrtc", sdp } });
        } else if (connection.type === "realtime_direct") {
          body = new FormData();
          body.set("sdp", sdp);
          body.set("session", JSON.stringify(connection.session));
        } else throw new Error("Unbekannter Verbindungstyp.");
        const result = await fetch(connection.url, {
          method: "POST", headers, body, signal: this.abort.signal, credentials: "omit",
        });
        if (!result.ok) throw new Error(`OpenAI HTTP ${result.status}. API-Key und Modellzugriff prüfen.`);
        answer = connection.type === "live_direct" ? (await result.json()).transport?.sdp : await result.text();
      }
      if (this.closed) return;
      if (!answer) throw new Error("OpenAI hat keine WebRTC-Antwort geliefert.");
      await peer.setRemoteDescription({ type: "answer", sdp: answer });
    } catch (error) {
      if (!this.closed) this.fail(error instanceof TypeError
        ? "Verbindungsaufbau fehlgeschlagen. Backend, Netzwerk und OpenAI-CORS prüfen."
        : error.message ?? "Voice Mode konnte nicht gestartet werden.");
    }
  }

  async json(response, message) {
    if (!response.ok) {
      let detail;
      try { detail = (await response.json()).detail; } catch { /* no body */ }
      throw new Error(typeof detail === "string" ? detail : `${message} (HTTP ${response.status}).`);
    }
    return response.json();
  }

  waitForIce(peer) {
    if (peer.iceGatheringState === "complete") return Promise.resolve();
    return new Promise((resolve, reject) => {
      const finish = (error) => {
        clearTimeout(timer);
        peer.removeEventListener("icegatheringstatechange", check);
        this.iceCancel = null;
        error ? reject(error) : resolve();
      };
      const check = () => { if (peer.iceGatheringState === "complete") finish(); };
      const timer = setTimeout(() => finish(new Error("WebRTC-ICE-Zeitüberschreitung.")), 10000);
      this.iceCancel = () => finish(new Error("Verbindungsaufbau beendet."));
      peer.addEventListener("icegatheringstatechange", check);
      check();
    });
  }

  event(event) {
    if (["session.started", "session.created", "session.updated"].includes(event.type)) {
      clearTimeout(this.connectTimer);
      this.ready = true;
      if (!this.stopping) this.onStatus("listening");
    }
    if (!this.stopping && event.type === "input_audio_buffer.speech_started") this.onStatus("speaking");
    if (!this.stopping && event.type === "input_audio_buffer.speech_stopped") this.onStatus("listening");
    for (const transcript of this.normalizer?.event(event) ?? []) this.publish(transcript);
    if (event.type === "session.closed") { this.dispose(); return; }
    if (event.type === "error" || event.type === "conversation.item.input_audio_transcription.failed" ||
        (event.type === "response.event" && event.event?.type === "response.failed") ||
        (event.type === "response.done" && event.response?.status === "failed")) {
      this.fail("OpenAI meldet einen Session- oder Modellfehler. Modellzugriff und Backend-Konfiguration prüfen.");
    }
  }

  publish(transcript) {
    this.onTranscript(transcript);
    this.pending.set(transcript.item_id, transcript);
    if (!this.syncTimer && !this.closed) this.syncTimer = setTimeout(() => { this.syncTimer = null; void this.flush(); }, 200);
  }

  flush(close = false) {
    clearTimeout(this.syncTimer);
    this.syncTimer = null;
    if (!this.plan) return this.delivery;
    // Send a final full snapshot to repair transient failures in earlier batches.
    const events = close ? [...(this.normalizer?.entries.values() ?? [])] : [...this.pending.values()];
    this.pending.clear();
    if (!close && !events.length) return this.delivery;
    const url = `/api/voice/sessions/${this.plan.session_id}/events`;
    this.delivery = this.delivery.then(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(url, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ events, close }), signal: controller.signal, credentials: "omit",
        });
        if (!response.ok) throw new Error("Transcript sync failed");
        this.syncError = false;
      } catch {
        if (!this.syncError) this.onError("Transkript konnte nicht mit dem Backend synchronisiert werden. Der Audiopfad ist unabhängig davon.");
        this.syncError = true;
      } finally { clearTimeout(timer); }
    });
    return this.delivery;
  }

  fail(message) {
    if (this.closed) return;
    this.onError(message);
    this.stop();
  }
  stop() {
    if (this.closed || this.stopping) return;
    this.stopping = true;
    this.releaseAudio();
    if (this.ready && this.plan?.provider === "gpt_live" && this.channel?.readyState === "open") {
      this.onStatus("stopping");
      this.closeTimer = setTimeout(() => this.dispose(), 3000);
      try { this.channel.send(JSON.stringify({ type: "session.close" })); } catch { this.dispose(); }
    } else this.dispose();
  }
  releaseAudio() {
    this.microphone?.getTracks().forEach((track) => { track.onended = null; track.stop(); });
    this.microphone = null;
    this.audio.pause();
    this.audio.srcObject = null;
  }
  dispose() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.connectTimer);
    clearTimeout(this.closeTimer);
    clearTimeout(this.disconnectTimer);
    clearTimeout(this.syncTimer);
    this.abort.abort();
    this.iceCancel?.();
    this.releaseAudio();
    this.channel?.close();
    this.peer?.close();
    this.channel = null;
    this.peer = null;
    for (const entry of this.normalizer?.finish() ?? []) this.publish(entry);
    this.onStatus("stopping");
    void this.flush(true).finally(() => this.onStatus("idle"));
  }
}

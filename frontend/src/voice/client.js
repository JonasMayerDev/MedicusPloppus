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

  async start(apiKey = "", patient = null) {
    this.onStatus("connecting");
    try {
      if (!apiKey.trim()) throw new Error("Please enter an OpenAI API key.");
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access requires localhost or HTTPS.");
      const peer = new RTCPeerConnection();
      this.peer = peer;
      peer.ontrack = ({ track, streams }) => {
        if (this.closed || this.stopping) return;
        this.audio.srcObject = streams[0] ?? new MediaStream([track]);
        this.audio.play().catch(() => this.onError("Click play in the audio player to hear the patient."));
      };
      peer.onconnectionstatechange = () => {
        if (this.closed) return;
        if (peer.connectionState === "failed") this.fail("WebRTC connection failed.");
        if (peer.connectionState === "disconnected") {
          clearTimeout(this.disconnectTimer);
          this.disconnectTimer = setTimeout(() => {
            if (!this.closed && peer.connectionState === "disconnected") this.fail("WebRTC connection lost.");
          }, 5000);
        }
      };
      const microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (this.closed) { microphone.getTracks().forEach((track) => track.stop()); return; }
      this.microphone = microphone;
      for (const track of microphone.getAudioTracks()) {
        track.onended = () => { if (!this.stopping) this.fail("Microphone access ended."); };
        peer.addTrack(track, microphone);
      }
      const channel = peer.createDataChannel("oai-events");
      this.channel = channel;
      channel.onmessage = ({ data }) => {
        if (this.closed) return;
        try { this.event(JSON.parse(data)); } catch { this.fail("Received an invalid provider event."); }
      };
      channel.onerror = () => this.fail("WebRTC data channel failed.");
      channel.onclose = () => { if (!this.closed) this.fail("The voice connection was closed."); };
      await peer.setLocalDescription(await peer.createOffer());
      if (this.closed) return;
      await this.waitForIce(peer);
      if (this.closed) return;
      this.connectTimer = setTimeout(() => this.fail("Connection timed out."), 35000);
      const response = await fetch("/api/voice/sessions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: patient ? JSON.stringify({ patient }) : "{}", signal: this.abort.signal, credentials: "omit",
      });
      if (this.closed) return;
      this.plan = await this.json(response, "Could not create a backend session");
      this.normalizer = new TranscriptNormalizer(this.plan.provider);
      if (this.closed) { void this.flush(true); return; }
      const sdp = peer.localDescription?.sdp;
      if (!sdp) throw new Error("No WebRTC offer available.");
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
        } else throw new Error("Unknown connection type.");
        const result = await fetch(connection.url, {
          method: "POST", headers, body, signal: this.abort.signal, credentials: "omit",
        });
        if (!result.ok) throw new Error(`OpenAI HTTP ${result.status}. Check your API key and model access.`);
        answer = connection.type === "live_direct" ? (await result.json()).transport?.sdp : await result.text();
      }
      if (this.closed) return;
      if (!answer) throw new Error("OpenAI returned no WebRTC answer.");
      await peer.setRemoteDescription({ type: "answer", sdp: answer });
    } catch (error) {
      if (!this.closed) this.fail(error instanceof TypeError
        ? "Connection failed. Check the backend, network and OpenAI CORS."
        : error.message ?? "Voice mode could not be started.");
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
      const timer = setTimeout(() => finish(new Error("WebRTC ICE timeout.")), 10000);
      this.iceCancel = () => finish(new Error("Connection setup cancelled."));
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
      this.fail("OpenAI reported a session or model error. Check model access and backend configuration.");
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
        if (!this.syncError) this.onError("Transcript could not be synced with the backend. Audio is not affected.");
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

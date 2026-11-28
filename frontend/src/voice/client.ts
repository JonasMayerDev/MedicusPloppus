import { TranscriptNormalizer } from "./normalize";
import { isRecord, parseProviderEvent, parseSdpAnswer, parseSessionPlan } from "./protocol";
import { EmotionMonitor } from "./emotion";
import type { EmotionDecisionEvent, ProviderEvent, SessionEvent, SessionPlan, Timer, Transcript, VoiceStatus } from "./protocol";

// Native WebRTC audio; backend traffic is configuration, transcripts and emotion changes.
export class VoiceClient {
  private readonly abort = new AbortController();
  private closed = false;
  private stopping = false;
  private ready = false;
  private readonly pending = new Map<string, SessionEvent>();
  private readonly emotionEvents = new Map<string, EmotionDecisionEvent>();
  private emotionMonitor?: EmotionMonitor;
  private peer: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private microphone: MediaStream | null = null;
  private plan?: SessionPlan;
  private normalizer?: TranscriptNormalizer;
  private disconnectTimer?: Timer;
  private connectTimer?: Timer;
  private syncTimer?: Timer;
  private closeTimer?: Timer;
  private iceCancel: (() => void) | null = null;
  private syncError = false;
  delivery: Promise<void> = Promise.resolve();

  constructor(
    private readonly onStatus: (status: VoiceStatus) => void,
    private readonly onTranscript: (transcript: Transcript) => void,
    private readonly onError: (message: string) => void,
    private readonly audio: HTMLAudioElement,
    private readonly onEmotionChanged: (event: EmotionDecisionEvent) => void = () => {},
  ) {}

  async start(apiKey: string, consultationId?: string): Promise<void> {
    this.onStatus("connecting");
    try {
      if (!apiKey.trim()) throw new Error("Please add your OpenAI API key in the settings.");
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access requires localhost or HTTPS.");
      const peer = new RTCPeerConnection();
      this.peer = peer;
      peer.ontrack = ({ track, streams }) => {
        if (this.closed || this.stopping) return;
        this.audio.srcObject = streams[0] ?? new MediaStream([track]);
        this.audio.play().catch(() => this.onError("Your browser blocked audio playback. Click anywhere on the page and try again."));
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
        try { this.event(parseProviderEvent(JSON.parse(String(data)))); } catch { this.fail("Received an invalid provider event."); }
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
        body: consultationId ? JSON.stringify({ consultation_id: consultationId }) : "{}",
        signal: this.abort.signal, credentials: "omit",
      });
      if (this.closed) return;
      this.plan = parseSessionPlan(await this.json(response, "Could not create a backend session"));
      this.normalizer = new TranscriptNormalizer(this.plan.provider);
      this.emotionMonitor = new EmotionMonitor(apiKey.trim(), this.plan.emotion_decision,
        () => [...(this.normalizer?.entries.values() ?? [])],
        (event) => {
          this.emotionEvents.set(event.decision_id, event);
          this.onEmotionChanged(event);
          this.enqueue(`emotion:${event.decision_id}`, event);
        }, this.onError);
      if (this.closed) { void this.flush(true); return; }
      const sdp = peer.localDescription?.sdp;
      if (!sdp) throw new Error("No WebRTC offer available.");
      const connection = this.plan.connection;
      const headers: Record<string, string> = { Authorization: `Bearer ${apiKey.trim()}` };
      let body: BodyInit;
      if (connection.type === "live_direct") {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify({ session: connection.session, transport: { type: "webrtc", sdp } });
      } else {
        const form = new FormData();
        form.set("sdp", sdp);
        form.set("session", JSON.stringify(connection.session));
        body = form;
      }
      const result = await fetch(connection.url, {
        method: "POST", headers, body, signal: this.abort.signal, credentials: "omit",
      });
      if (!result.ok) throw new Error(`OpenAI HTTP ${result.status}. Check your API key and model access.`);
      const answer = connection.type === "live_direct" ? parseSdpAnswer(await result.json()) : await result.text();
      if (this.closed) return;
      if (!answer) throw new Error("OpenAI returned no WebRTC answer.");
      await peer.setRemoteDescription({ type: "answer", sdp: answer });
    } catch (error) {
      if (!this.closed) this.fail(error instanceof TypeError
        ? "Connection failed. Check the backend, network and OpenAI CORS."
        : error instanceof Error ? error.message : "Voice mode could not be started.");
    }
  }

  private async json(response: Response, message: string): Promise<unknown> {
    if (!response.ok) {
      let detail: unknown;
      try {
        const value: unknown = await response.json();
        if (isRecord(value)) detail = value.detail;
      } catch { /* no body */ }
      throw new Error(typeof detail === "string" ? detail : `${message} (HTTP ${response.status}).`);
    }
    return response.json();
  }

  private waitForIce(peer: RTCPeerConnection): Promise<void> {
    if (peer.iceGatheringState === "complete") return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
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

  event(event: ProviderEvent): void {
    if (["session.started", "session.created", "session.updated"].includes(event.type)) {
      clearTimeout(this.connectTimer);
      this.ready = true;
      if (!this.closed && !this.stopping) {
        this.onStatus("listening");
        this.emotionMonitor?.start();
      }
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

  private publish(transcript: Transcript): void {
    this.onTranscript(transcript);
    this.enqueue(`transcript:${transcript.item_id}`, transcript);
  }

  private enqueue(key: string, event: SessionEvent): void {
    this.pending.set(key, event);
    if (!this.syncTimer && !this.closed) this.syncTimer = setTimeout(() => { this.syncTimer = undefined; void this.flush(); }, 200);
  }

  flush(close = false): Promise<void> {
    clearTimeout(this.syncTimer);
    this.syncTimer = undefined;
    if (!this.plan) return this.delivery;
    // Send a final full snapshot to repair transient failures in earlier batches.
    const events = close ? [...(this.normalizer?.entries.values() ?? []), ...this.emotionEvents.values()] : [...this.pending.values()];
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
        if (!this.syncError) this.onError("The conversation and emotions could not be saved. Audio is not affected.");
        this.syncError = true;
      } finally { clearTimeout(timer); }
    });
    return this.delivery;
  }

  private fail(message: string): void {
    if (this.closed) return;
    this.onError(message);
    this.stop();
  }
  stop(): void {
    if (this.closed || this.stopping) return;
    this.stopping = true;
    this.emotionMonitor?.stop();
    this.releaseAudio();
    if (this.ready && this.plan?.provider === "gpt_live" && this.channel?.readyState === "open") {
      this.onStatus("stopping");
      this.closeTimer = setTimeout(() => this.dispose(), 3000);
      try { this.channel.send(JSON.stringify({ type: "session.close" })); } catch { this.dispose(); }
    } else this.dispose();
  }
  private releaseAudio(): void {
    this.microphone?.getTracks().forEach((track) => { track.onended = null; track.stop(); });
    this.microphone = null;
    this.audio.pause();
    this.audio.srcObject = null;
  }
  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.emotionMonitor?.stop();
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

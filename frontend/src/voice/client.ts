import { TranscriptNormalizer } from "./normalize";
import { isRecord, parseProviderEvent, parseSdpAnswer, parseSessionPlan } from "./protocol";
import { EmotionMonitor } from "./emotion";
import { api } from "../api";
import type { DiagnosticEvent, DiagnosticUpdate } from "../diagnostics";
import type { EmotionDecisionEvent, FunctionCall, ProviderCommand, ProviderEvent, SessionEvent, SessionPlan, Timer, Transcript, VoiceStatus } from "./protocol";

// After the patient walks out, the connection stays open until the farewell has been spoken.
const LEAVE_FIRST_MS = 8000;
const LEAVE_QUIET_MS = 3500;
const LEAVE_MAX_MS = 20000;

type ToolResponse = { pending: number; calls: number; complete: boolean; cancelled: boolean; continued: boolean };

// Native WebRTC audio; backend traffic is configuration, transcripts and emotion changes.
export class VoiceClient {
  private readonly abort = new AbortController();
  private closed = false;
  private stopping = false;
  private ready = false;
  private readonly pending = new Map<string, SessionEvent>();
  private readonly emotionEvents = new Map<string, EmotionDecisionEvent>();
  private emotionMonitor?: EmotionMonitor;
  private readonly diagnosticEvents = new Map<string, string>();
  private readonly handledCalls = new Set<string>();
  private readonly activeResponses = new Map<string, string>();
  private readonly toolResponses = new Map<string, ToolResponse>();
  private realtimeResponding = false;
  private pendingSteering = false;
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
  private leaveRequested = false;
  private readonly consentPending = new Set<string>();
  private leaveTimer?: Timer;
  private leaveDeadline?: Timer;
  delivery: Promise<void> = Promise.resolve();

  constructor(
    private readonly onStatus: (status: VoiceStatus) => void,
    private readonly onTranscript: (transcript: Transcript) => void,
    private readonly onError: (message: string) => void,
    private readonly audio: HTMLAudioElement,
    private readonly onEmotionChanged: (event: EmotionDecisionEvent) => void = () => {},
    private readonly onDiagnostic: (update: DiagnosticUpdate) => void = () => {},
<<<<<<< HEAD
    private readonly onPatientLeft: (reason: string) => void = () => {},
    private readonly permissions: () => Record<string, boolean> = () => ({}),
=======
    private readonly onPatientAudio: (stream: MediaStream | null) => void = () => {},
>>>>>>> 3ac20d1a4d3c32784ccec077ba8b18bc4f4fae1f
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
        if (track.kind && track.kind !== "audio") return;
        const patientStream = streams[0] ?? new MediaStream([track]);
        this.audio.srcObject = patientStream;
        this.onPatientAudio(patientStream);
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
        }, this.onError, () => [...this.diagnosticEvents.values()], (choice) => this.recordConsent(choice));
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
    this.handleTools(event);
    for (const transcript of this.normalizer?.event(event) ?? []) this.publish(transcript);
    if (event.type === "session.closed") { this.dispose(); return; }
    if (event.type === "error" || event.type === "conversation.item.input_audio_transcription.failed" ||
        (event.type === "response.event" && event.event?.type === "response.failed") ||
        (event.type === "response.done" && event.response?.status === "failed")) {
      this.fail("OpenAI reported a session or model error. Check model access and backend configuration.");
    }
  }

  private publish(transcript: Transcript): void {
    if (this.leaveRequested && transcript.role === "assistant" && !this.stopping) this.scheduleLeave();
    this.onTranscript(transcript);
    this.enqueue(`transcript:${transcript.item_id}`, transcript);
  }

  /** Simulation context is separate from spoken transcripts, but also feeds Decisions. */
  observeDiagnostic(event: DiagnosticEvent): void {
    if (this.closed || this.stopping || this.diagnosticEvents.has(event.id)) return;
    this.diagnosticEvents.set(event.id, event.message);
    if (!event.steering || !this.ready) return;
    if (this.plan?.provider === "gpt_live") {
      this.send({ type: "session.instructions.append", event_id: `diagnostic_${event.id}`,
        delegation_id: null, content: event.steering });
    } else {
      this.send({ type: "conversation.item.create", item: { type: "message", role: "system",
        content: [{ type: "input_text", text: event.steering }] } });
      if (this.realtimeResponding) this.pendingSteering = true;
      else this.send({ type: "response.create" });
    }
  }

  private send(command: ProviderCommand): void {
    if (!this.closed && !this.stopping && this.channel?.readyState === "open") this.channel.send(JSON.stringify(command));
  }

  private handleTools(event: ProviderEvent): void {
    if (this.closed || this.stopping || !this.plan) return;
    const live = this.plan.provider === "gpt_live";
    const native = live ? event.event : event;
    if (!native) return;
    const context = live ? event.delegation_id ?? "live" : "realtime";
    if (native.type === "response.created") {
      if (native.response?.id) this.activeResponses.set(context, native.response.id);
      if (!live) this.realtimeResponding = true;
    }
    const key = native.response_id ?? native.response?.id ?? this.activeResponses.get(context) ?? context;
    const response = this.toolResponses.get(key) ?? { pending: 0, calls: 0, complete: false, cancelled: false, continued: false };
    this.toolResponses.set(key, response);
    if (native.type === "response.output_item.done" && native.item && !this.handledCalls.has(native.item.call_id)) {
      this.handledCalls.add(native.item.call_id);
      response.calls++;
      response.pending++;
      void this.executeTool(native.item, live).finally(() => {
        response.pending--;
        this.continueToolResponse(response);
      });
    }
    if (native.type === (live ? "response.completed" : "response.done") || native.type === "response.failed") {
      response.complete = true;
      response.cancelled = native.type === "response.failed" || ["cancelled", "failed", "incomplete"].includes(native.response?.status ?? "");
      if (!live) this.realtimeResponding = false;
      this.continueToolResponse(response);
      if (!live && this.pendingSteering && (!response.calls || response.cancelled)) {
        this.pendingSteering = false;
        this.send({ type: "response.create" });
      }
    }
  }

  private continueToolResponse(response: ToolResponse): void {
    if (!response.calls || response.pending || !response.complete || response.cancelled || response.continued) return;
    response.continued = true;
    this.pendingSteering = false;
    this.send({ type: "response.create" });
  }

  private async executeTool(call: FunctionCall, live: boolean): Promise<void> {
    let result: unknown;
    const controller = new AbortController();
    const abort = () => controller.abort();
    this.abort.signal.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, 10000);
    try {
      const args: unknown = JSON.parse(call.arguments);
      if (call.name === "leave_consultation") {
        result = await this.leave(call, args, controller.signal);
        return;
      }
      if (call.name !== "set_diagnostic_permission" || !isRecord(args) || Object.keys(args).length !== 2
          || typeof args.action_id !== "string" || typeof args.granted !== "boolean" || !this.plan) {
        throw new Error("Use set_diagnostic_permission with exactly action_id and granted (boolean).");
      }
      if (args.granted && this.permissions()[args.action_id]) {
        result = { ok: true, action_id: args.action_id, granted: true, note: "Permission was already recorded." };
        return;
      }
      const update = await api.diagnosticPermission(this.plan.session_id,
        { call_id: call.call_id, action_id: args.action_id, granted: args.granted }, controller.signal);
      if (this.closed || this.stopping) return;
      if (!update.event || !update.permissions) throw new Error("Invalid permission response");
      this.observeDiagnostic(update.event);
      this.onDiagnostic(update);
      result = { ok: true, action_id: args.action_id, granted: args.granted };
    } catch (error) {
      result = { ok: false, error: error instanceof Error ? error.message : "Permission could not be recorded" };
      if (!this.closed && !this.stopping) {
        this.onError(call.name === "leave_consultation" ? "Could not record that the patient left."
          : "Could not confirm the permission update. Please retry the consent discussion.");
      }
    } finally {
      clearTimeout(timeout);
      this.abort.signal.removeEventListener("abort", abort);
      this.send({ type: live ? "response.item.create" : "conversation.item.create",
        item: { type: "function_call_output", call_id: call.call_id, output: JSON.stringify(result) } });
    }
  }

  /** A spoken agreement detected by the classifier unlocks the examination even without a tool call. */
  /** Choices are an action id (agreed), revoke:<action id> or revoke:all (permission taken back). */
  private recordConsent(choice: string): void {
    const granted = !choice.startsWith("revoke:");
    const target = granted ? choice : choice.slice("revoke:".length);
    const current = this.permissions();
    const actions = target === "all" ? Object.keys(current).filter((id) => current[id]) : [target];
    for (const actionId of actions) {
      if (!!current[actionId] !== granted) void this.setPermission(actionId, granted);
    }
  }

  private async setPermission(actionId: string, granted: boolean): Promise<void> {
    if (this.closed || this.stopping || !this.plan || this.consentPending.has(actionId)) return;
    this.consentPending.add(actionId);
    try {
      const update = await api.diagnosticPermission(this.plan.session_id,
        { call_id: `spoken-${granted ? "consent" : "revoke"}-${actionId}-${Date.now()}`, action_id: actionId, granted }, this.abort.signal);
      if (this.closed || this.stopping || !update.event || !update.permissions) return;
      this.observeDiagnostic(update.event);
      this.onDiagnostic(update);
    } catch { /* the consent tool or the next decision can still record it */ }
    finally { this.consentPending.delete(actionId); }
  }

  /** The patient walks out: record it, mute the doctor, and hang up once the farewell is spoken. */
  private async leave(call: FunctionCall, args: unknown, signal: AbortSignal): Promise<unknown> {
    if (!isRecord(args) || typeof args.reason !== "string" || !this.plan) {
      throw new Error("Use leave_consultation with exactly reason (string).");
    }
    const reason = args.reason;
    await api.patientLeft(this.plan.session_id, { call_id: call.call_id, reason }, signal);
    if (this.closed || this.stopping) return { ok: true };
    this.leaveRequested = true;
    this.microphone?.getAudioTracks().forEach((track) => { track.enabled = false; });
    this.onPatientLeft(reason);
    this.scheduleLeave(LEAVE_FIRST_MS);
    this.leaveDeadline = setTimeout(() => this.stop(), LEAVE_MAX_MS);
    return { ok: true, left: true,
      note: "You have left. If you have not said your farewell yet, say one short angry goodbye now, then nothing more." };
  }

  private scheduleLeave(delay = LEAVE_QUIET_MS): void {
    clearTimeout(this.leaveTimer);
    this.leaveTimer = setTimeout(() => this.stop(), delay);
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
    this.onPatientAudio(null);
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
    clearTimeout(this.leaveTimer);
    clearTimeout(this.leaveDeadline);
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

import { afterEach } from "node:test";
import { strict as assert } from "node:assert";
import { EMOTIONS } from "../src/voice/protocol";
import type { EmotionDecisionConfig, Provider, ProviderCommand, ProviderEvent, SessionEvent, SessionPlan } from "../src/voice/protocol";

const originals = new Map<string, PropertyDescriptor | undefined>();
const cleanups: (() => void | Promise<void>)[] = [];

export function stubGlobal(name: string, value: unknown): void {
  if (!originals.has(name)) originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

export function cleanup(fn: () => void | Promise<void>): void { cleanups.push(fn); }

afterEach(async () => {
  try { for (const fn of cleanups.splice(0).reverse()) await fn(); }
  finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    originals.clear();
  }
});

export class MockTrack {
  stopped = false;
  onended: (() => void) | null = null;
  stop(): void { this.stopped = true; }
}

export class MockStream {
  readonly track = new MockTrack();
  getTracks(): MockTrack[] { return [this.track]; }
  getAudioTracks(): MockTrack[] { return [this.track]; }
}

class MockChannel {
  readyState: RTCDataChannelState = "open";
  closed = false;
  readonly sent: ProviderCommand[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send(raw: string): void { this.sent.push(JSON.parse(raw) as ProviderCommand); }
  receive(event: ProviderEvent): void { this.onmessage?.({ data: JSON.stringify(event) }); }
  close(): void { this.closed = true; this.readyState = "closed"; this.onclose?.(); }
}

class MockPeer {
  iceGatheringState: RTCIceGatheringState = "complete";
  connectionState: RTCPeerConnectionState = "new";
  closed = false;
  readonly channel = new MockChannel();
  track: MockTrack | null = null;
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  ontrack: ((event: { track: MockTrack; streams: MockStream[] }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  addTrack(track: MockTrack): void { this.track = track; }
  createDataChannel(label: string): MockChannel { assert.equal(label, "oai-events"); return this.channel; }
  async createOffer(): Promise<RTCSessionDescriptionInit> { return { type: "offer", sdp: "offer" }; }
  async setLocalDescription(value: RTCSessionDescriptionInit): Promise<void> { this.localDescription = value; }
  async setRemoteDescription(value: RTCSessionDescriptionInit): Promise<void> { this.remoteDescription = value; }
  addEventListener(): void {}
  removeEventListener(): void {}
  close(): void { this.closed = true; }
}

export type Request = { url: string; options: RequestInit };
export type WireBody = {
  session?: { instructions: string };
  transport?: { type: string; sdp: string };
  events?: SessionEvent[];
  close?: boolean;
};

export function requestBody(request: Request): WireBody {
  assert.equal(typeof request.options.body, "string");
  return JSON.parse(request.options.body as string) as WireBody;
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

export const emotionConfig: EmotionDecisionConfig = {
  model: "gpt-6-luna", interval_ms: 2000,
  patient_text: "backend patient", initial_emotion: null,
  question: { type: "choice", name: "patient_emotion", instructions: "Assess the patient",
    choices: EMOTIONS.map((value) => ({ value, description: value })) },
};

function plan(provider: Provider): SessionPlan {
  if (provider === "gpt_live") return {
    session_id: "s1", provider, emotion_decision: emotionConfig,
    connection: { type: "live_direct", url: "https://api.openai.com/v1/live/sessions", session: {
      model: "backend-model", instructions: "backend patient", audio: { output: { voice: "stone" } },
    } },
  };
  return {
    session_id: "s1", provider, emotion_decision: emotionConfig,
    connection: { type: "realtime_direct", url: "https://api.openai.com/v1/realtime/calls", session: {
      type: "realtime", model: "backend-model", instructions: "backend patient", output_modalities: ["audio"],
      audio: {
        input: { transcription: { model: "transcriber" }, turn_detection: {
          type: "server_vad", threshold: .5, prefix_padding_ms: 300, silence_duration_ms: 500,
          create_response: true, interrupt_response: true,
        } },
        output: { voice: "marin" },
      },
    } },
  };
}

export function browser(options: {
  provider?: Provider;
  getUserMedia?: () => Promise<MockStream>;
} = {}) {
  const requests: Request[] = [];
  const stream = new MockStream();
  const audio = { srcObject: null as unknown, pause(): void {}, async play(): Promise<void> {} };
  let peer: MockPeer | undefined;
  stubGlobal("navigator", { mediaDevices: { getUserMedia: options.getUserMedia ?? (async () => stream) } });
  stubGlobal("RTCPeerConnection", class extends MockPeer {
    constructor() {
      super();
      peer = this;
    }
  });
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    requests.push({ url, options: init });
    if (url === "/api/voice/sessions") return Response.json(plan(options.provider ?? "gpt_live"));
    if (url.endsWith("/diagnostics/permission")) {
      const body = JSON.parse(String(init.body)) as { action_id: string; granted: boolean; call_id: string };
      return Response.json({ permissions: { [body.action_id]: body.granted }, event: {
        type: "diagnostic", id: body.call_id, key: `diagnostic:${body.call_id}`, created_at: 1,
        action_id: body.action_id, label: body.action_id, kind: "body", images: [],
        status: body.granted ? "approved" : "revoked", granted: body.granted, message: "Patient consent recorded",
      } });
    }
    if (url.startsWith("/api/")) return Response.json({ status: "ok" });
    if (url.endsWith("/decisions")) return Response.json({ answers: [{ type: "choice", name: "patient_emotion", choice: "sad" }] });
    if (url.endsWith("/realtime/calls")) return new Response("answer", { status: 201 });
    return Response.json({ session: { id: "live-test" }, transport: { sdp: "answer" } }, { status: 201 });
  };
  stubGlobal("fetch", fetcher);
  return {
    requests, stream, audio, fetcher,
    element: audio as unknown as HTMLAudioElement,
    createdPeer: () => peer,
    peer: () => { assert.ok(peer); return peer; },
  };
}

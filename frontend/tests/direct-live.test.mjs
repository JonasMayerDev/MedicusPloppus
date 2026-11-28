// Runs without npm dependencies: node frontend/tests/direct-live.test.mjs
// Also runs under GJS in environments without Node.js.
import { DEFAULT_CONFIG, DirectLive, sessionConfig } from "../public/direct-live.js";

if (typeof globalThis.setTimeout === "undefined") {
  const { default: GLib } = await import("gi://GLib");
  globalThis.setTimeout = (fn, ms) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { fn(); return GLib.SOURCE_REMOVE; });
  globalThis.clearTimeout = (id) => { if (id) GLib.Source.remove(id); };
}
if (typeof globalThis.AbortController === "undefined") {
  globalThis.AbortController = class { signal = { aborted: false }; abort() { this.signal.aborted = true; } };
}
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function setup(getUserMedia) {
  const track = { stopped: false, stop() { this.stopped = true; } };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const audio = { srcObject: null, pause() {}, play: async () => {} };
  const errors = [];
  const captions = [];
  const requests = [];
  let peer;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    mediaDevices: { getUserMedia: getUserMedia ?? (async () => stream) },
  } });
  globalThis.RTCPeerConnection = class {
    iceGatheringState = "complete";
    connectionState = "new";
    closed = false;
    channel = { readyState: "open", sent: [], close() { this.closed = true; }, send(raw) { this.sent.push(JSON.parse(raw)); } };
    constructor() { peer = this; }
    addTrack(value) { this.track = value; }
    createDataChannel(label) { assert(label === "oai-events", "channel label"); return this.channel; }
    async createOffer() { return { type: "offer", sdp: "test-offer" }; }
    async setLocalDescription(offer) { this.localDescription = offer; }
    async setRemoteDescription(answer) { this.answer = answer; }
    close() { this.closed = true; }
    addEventListener() {}
    removeEventListener() {}
  };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 201, json: async () => ({ session: { id: "live-test" }, transport: { sdp: "test-answer" } }) };
  };
  const client = new DirectLive(audio, {
    error: (error) => errors.push(error),
    transcript: (role, delta) => captions.push([role, delta]),
  });
  return { client, track, stream, audio, errors, captions, requests, peer: () => peer };
}

test("config preserves Try it out settings and enables native transcripts", async () => {
  const original = JSON.stringify(DEFAULT_CONFIG);
  const config = sessionConfig(DEFAULT_CONFIG);
  assert(config.audio.output.voice === "stone", "stone voice");
  assert(config.delegation.responses.model === "gpt-6-luna", "reasoning model");
  assert(config.client.data_channel.allowed_server_events.some((e) => e.type === "session.input_transcript.delta"), "user transcript enabled");
  assert(config.client.data_channel.allowed_server_events.some((e) => e.type === "session.output_transcript.delta"), "assistant transcript enabled");
  assert(JSON.stringify(DEFAULT_CONFIG) === original, "input config unchanged");
  const pcm = sessionConfig({ session: { model: "gpt-live-1.1", audio: { format: { rate: 24000 } } } });
  assert(!("format" in pcm.audio), "WebRTC negotiates audio format");
});

test("connects directly to OpenAI, receives audio and native transcripts, closes gracefully", async () => {
  const s = setup();
  await s.client.start("test-key", DEFAULT_CONFIG);
  try {
    assert(s.errors.length === 0, "no startup error");
    assert(s.requests.length === 1, "one session request");
    const { url, options } = s.requests[0];
    assert(url === "https://api.openai.com/v1/live/sessions", "direct OpenAI endpoint");
    assert(options.headers.Authorization === "Bearer test-key", "direct authentication");
    const body = JSON.parse(options.body);
    assert(body.transport.type === "webrtc" && body.transport.sdp === "test-offer", "SDP offer");
    assert(s.peer().answer.sdp === "test-answer", "SDP answer applied");
    assert(s.peer().track === s.track, "native microphone track");
    s.peer().ontrack({ track: {}, streams: [s.stream] });
    assert(s.audio.srcObject === s.stream, "native playback track");
    const channel = s.peer().channel;
    channel.onmessage({ data: JSON.stringify({ type: "session.started" }) });
    channel.onmessage({ data: JSON.stringify({ type: "session.input_transcript.delta", delta: "Hi" }) });
    channel.onmessage({ data: JSON.stringify({ type: "session.output_transcript.delta", delta: "Hello" }) });
    assert(s.captions[0][0] === "user" && s.captions[1][0] === "assistant", "native transcript roles");
    s.client.stop();
    assert(s.track.stopped && s.audio.srcObject === null, "local audio released immediately");
    assert(channel.sent.length === 1 && channel.sent[0].type === "session.close", "only session.close sent");
    assert(!s.peer().closed, "await terminal event");
    channel.onmessage({ data: JSON.stringify({ type: "session.closed" }) });
    assert(s.peer().closed && channel.closed, "WebRTC and channel released");
  } finally { s.client.dispose(); }
});

test("Stop during microphone permission releases a late stream without fetching", async () => {
  let grant;
  const s = setup(() => new Promise((resolve) => { grant = resolve; }));
  const pending = s.client.start("test-key", DEFAULT_CONFIG);
  s.client.stop();
  grant(s.stream);
  await pending;
  assert(s.track.stopped && s.peer().closed, "late microphone and peer released");
  assert(s.requests.length === 0, "no session after Stop");
});

test("CORS/network failure releases microphone and does not expose the API key", async () => {
  const s = setup();
  globalThis.fetch = async () => { throw new TypeError("network failure"); };
  await s.client.start("private-test-key", DEFAULT_CONFIG);
  assert(s.errors.length === 1 && s.errors[0].includes("CORS"), "actionable direct connection error");
  assert(!s.errors[0].includes("private-test-key"), "key stays out of errors");
  assert(s.track.stopped && s.peer().closed, "failure releases resources");
});

test("Stop cancels pending ICE gathering", async () => {
  const s = setup();
  const OriginalPeer = globalThis.RTCPeerConnection;
  let gathering;
  const waiting = new Promise((resolve) => { gathering = resolve; });
  globalThis.RTCPeerConnection = class extends OriginalPeer {
    iceGatheringState = "gathering";
    addEventListener() { gathering(); }
  };
  const pending = s.client.start("test-key", DEFAULT_CONFIG);
  await waiting;
  s.client.stop();
  await pending;
  assert(s.track.stopped && s.peer().closed, "ICE cancellation releases resources");
  assert(s.requests.length === 0, "no fetch after cancelled ICE");
});

for (const [name, fn] of tests) {
  await fn();
  console.log(`PASS: ${name}`);
}
console.log(`${tests.length} direct Live tests passed.`);

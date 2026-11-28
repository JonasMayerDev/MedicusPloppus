import { VoiceClient } from "../src/voice/client.js";
import { TranscriptNormalizer } from "../src/voice/normalize.js";
import { readApiKey, saveApiKey } from "../src/voice/key-cookie.js";

if (typeof globalThis.setTimeout === "undefined") {
  const { default: GLib } = await import("gi://GLib");
  globalThis.setTimeout = (fn, ms) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { fn(); return GLib.SOURCE_REMOVE; });
  globalThis.clearTimeout = (id) => { if (id) GLib.Source.remove(id); };
}
if (typeof globalThis.AbortController === "undefined") {
  globalThis.AbortController = class { signal = { aborted: false }; abort() { this.signal.aborted = true; } };
}
globalThis.FormData = class { fields = new Map(); set(k, v) { this.fields.set(k, v); } get(k) { return this.fields.get(k); } };
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function setup(provider = "gpt_live", getUserMedia) {
  const requests = [];
  const errors = [];
  const captions = [];
  const statuses = [];
  const track = { stopped: false, stop() { this.stopped = true; } };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const audio = { srcObject: null, pause() {}, play: async () => {} };
  let peer;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: {
    getUserMedia: getUserMedia ?? (async () => stream),
  } } });
  globalThis.RTCPeerConnection = class {
    iceGatheringState = "complete";
    connectionState = "new";
    channel = { readyState: "open", sent: [], send(raw) { this.sent.push(JSON.parse(raw)); }, close() { this.closed = true; } };
    constructor() { peer = this; }
    addTrack(track) { this.track = track; }
    createDataChannel() { return this.channel; }
    async createOffer() { return { type: "offer", sdp: "offer" }; }
    async setLocalDescription(offer) { this.localDescription = offer; }
    async setRemoteDescription(answer) { this.answer = answer; }
    addEventListener() {}
    removeEventListener() {}
    close() { this.closed = true; }
  };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (url === "/api/voice/sessions") return { ok: true, json: async () => ({
      session_id: "s1", provider,
      connection: { type: provider === "gpt_live" ? "live_direct" : "realtime_direct",
        url: `https://api.openai.com/v1/${provider === "gpt_live" ? "live/sessions" : "realtime/calls"}`,
        session: { model: "backend-model", instructions: "backend patient", audio: { output: { voice: "stone" } } } },
    }) };
    if (url.startsWith("/api/")) return { ok: true, json: async () => ({ status: "ok" }) };
    return { ok: true, json: async () => ({ transport: { sdp: "answer" } }), text: async () => "answer" };
  };
  const client = new VoiceClient((status) => statuses.push(status), (entry) => captions.push(entry), (error) => errors.push(error), audio);
  return { client, requests, errors, captions, statuses, track, stream, audio, peer: () => peer };
}

test("Live uses backend configuration, direct native WebRTC, and sends only transcripts to backend", async () => {
  const s = setup();
  await s.client.start("browser-key");
  try {
    assert(s.errors.length === 0, "startup succeeded");
    assert(s.requests.length === 2, "only config and direct OpenAI handshake");
    const create = s.requests[0];
    assert(create.options.body === "{}" && create.options.credentials === "omit", "key cookie is excluded from backend fetch");
    const direct = s.requests[1];
    assert(direct.url === "https://api.openai.com/v1/live/sessions", "direct Live endpoint");
    assert(direct.options.headers.Authorization === "Bearer browser-key", "browser key goes to OpenAI");
    const body = JSON.parse(direct.options.body);
    assert(body.session.instructions === "backend patient", "backend selects patient");
    assert(body.transport.sdp === "offer", "SDP offer");
    assert(s.peer().track === s.track && s.peer().answer.sdp === "answer", "native media signaling");
    s.peer().ontrack({ track: s.track, streams: [s.stream] });
    assert(s.audio.srcObject === s.stream, "native audio playback");
    s.client.event({ type: "session.started" });
    s.client.event({ type: "session.input_transcript.delta", delta: "Hello", start_ms: 0, end_ms: 100 });
    await s.client.flush();
    const batch = JSON.parse(s.requests.at(-1).options.body);
    assert(batch.events[0].text === "Hello" && batch.events[0].role === "user", "native transcript synchronized");
    s.client.stop();
    assert(s.track.stopped && s.audio.srcObject === null, "Stop immediately releases audio");
    assert(s.peer().channel.sent[0].type === "session.close", "Live graceful close");
    s.client.event({ type: "session.closed" });
    await s.client.delivery;
    const finalBatch = JSON.parse(s.requests.at(-1).options.body);
    assert(finalBatch.close && finalBatch.events[0].final, "final transcript snapshot and close");
    assert(s.peer().closed, "peer released");
    for (const request of s.requests.filter((r) => r.url.startsWith("/api/"))) {
      assert(!request.options.body.includes("browser-key"), "no key in backend body");
      assert(!request.options.headers.Authorization, "no backend authorization key");
      assert(request.options.credentials === "omit", "no cookie in backend API request");
    }
  } finally { s.client.dispose(); await s.client.delivery; }
});

test("Realtime uses direct SDP multipart with backend configuration", async () => {
  const s = setup("openai_realtime");
  await s.client.start("browser-key");
  assert(s.errors.length === 0, "Realtime startup succeeded");
  assert(s.requests[1].url.endsWith("/realtime/calls"), "GA WebRTC endpoint");
  assert(s.requests[1].options.body.get("sdp") === "offer", "multipart SDP");
  assert(JSON.parse(s.requests[1].options.body.get("session")).instructions === "backend patient", "multipart patient config");
  s.client.event({ type: "session.created" });
  s.client.stop();
  await s.client.delivery;
  assert(s.track.stopped && s.peer().closed, "Realtime close releases resources");
});

test("Patient settings from the setup UI are sent to the backend session request", async () => {
  const s = setup("openai_realtime");
  const patient = { disease_id: "tia", symptom_ids: ["speech"], traits: { trust: 10 } };
  await s.client.start("browser-key", patient);
  const create = s.requests.find((request) => request.url === "/api/voice/sessions");
  assert(JSON.stringify(JSON.parse(create.options.body)) === JSON.stringify({ patient }), "patient settings in body");
  assert(!create.options.body.includes("browser-key"), "no key in backend body");
  s.client.stop();
  await s.client.delivery;
});

test("Stop during pending microphone permission releases late tracks without opening a session", async () => {
  let grant;
  const s = setup("gpt_live", () => new Promise((resolve) => { grant = resolve; }));
  const pending = s.client.start("browser-key");
  s.client.stop();
  grant(s.stream);
  await pending;
  await s.client.delivery;
  assert(s.track.stopped && s.peer().closed, "late stream released");
  assert(s.requests.length === 0, "no session created after Stop");
});

test("Empty key does not request microphone or create a backend session", async () => {
  const s = setup();
  await s.client.start("");
  await s.client.delivery;
  assert(s.errors.length === 1 && !s.peer() && !s.requests.length, "early validation");
});

test("Transcript sync failure does not block audio; final snapshot repairs the history", async () => {
  const s = setup();
  await s.client.start("browser-key");
  s.client.event({ type: "session.started" });
  const fetchWorking = globalThis.fetch;
  globalThis.fetch = async (url, options) => url.endsWith("/events") ? { ok: false } : fetchWorking(url, options);
  s.client.event({ type: "session.output_transcript.delta", delta: "A cough", start_ms: 0, end_ms: 300 });
  await s.client.flush();
  assert(s.errors.length === 1 && !s.peer().closed, "telemetry failure does not tear down audio");
  globalThis.fetch = fetchWorking;
  s.client.event({ type: "session.closed" });
  await s.client.delivery;
  const final = JSON.parse(s.requests.at(-1).options.body);
  assert(final.close && final.events[0].text === "A cough", "final snapshot repairs missed batch");
});

test("Live captions preserve overlapping speakers and Realtime final transcripts replace deltas", async () => {
  const n = new TranscriptNormalizer("gpt_live");
  const a = n.event({ type: "session.input_transcript.delta", delta: "I have", start_ms: 0, end_ms: 200 })[0];
  n.event({ type: "session.output_transcript.delta", delta: "Go on", start_ms: 100, end_ms: 300 });
  const b = n.event({ type: "session.input_transcript.delta", delta: " a cough", start_ms: 300, end_ms: 500 })[0];
  assert(a.item_id === b.item_id && b.text === "I have a cough", "independent speaker grouping");
  const split = n.event({ type: "session.input_transcript.delta", delta: "Since Monday", start_ms: 1600, end_ms: 2000 });
  assert(split[0].final && split[0].item_id !== split[1].item_id, "timestamp gap creates a display segment");
  const r = new TranscriptNormalizer("openai_realtime");
  r.event({ type: "conversation.item.input_audio_transcription.delta", item_id: "u1", delta: "Hi" });
  const final = r.event({ type: "conversation.item.input_audio_transcription.completed", item_id: "u1", transcript: "Hi Alex" })[0];
  assert(final.text === "Hi Alex" && final.final, "final transcript replaces rather than duplicates");
});

test("Cookie persistence round-trips the key and supports clearing and HTTPS", async () => {
  globalThis.document = { cookie: "unrelated=value" };
  if (!globalThis.window) globalThis.window = {};
  globalThis.window.location = { protocol: "https:" };
  saveApiKey("  sk-test+/=  ");
  assert(readApiKey() === "sk-test+/=", "cookie value round-trip");
  assert(document.cookie.includes("SameSite=Strict") && document.cookie.includes("; Secure"), "cookie attributes");
  assert(document.cookie.includes("Max-Age=2592000"), "30 day persistence");
  saveApiKey("");
  assert(readApiKey() === "" && document.cookie.includes("Max-Age=0"), "clear cookie");
});

for (const [name, fn] of tests) { await fn(); console.log(`PASS: ${name}`); }
console.log(`${tests.length} browser voice tests passed.`);

import { strict as assert } from "node:assert";
import { test } from "node:test";
import { VoiceClient } from "../src/voice/client";
import { TranscriptNormalizer } from "../src/voice/normalize";
import { readApiKey, saveApiKey } from "../src/voice/key-cookie";
import { parseProviderEvent, parseSessionPlan } from "../src/voice/protocol";
import type { EmotionDecisionEvent, Transcript, VoiceStatus } from "../src/voice/protocol";
import type { DiagnosticEvent, DiagnosticUpdate } from "../src/diagnostics";
import { browser, cleanup, deferred, MockStream, requestBody, stubGlobal } from "./browser";

function setup(options: Parameters<typeof browser>[0] = {}) {
  const s = browser(options);
  const errors: string[] = [];
  const captions: Transcript[] = [];
  const statuses: VoiceStatus[] = [];
  const emotions: EmotionDecisionEvent[] = [];
  const diagnostics: DiagnosticUpdate[] = [];
  const patientAudio: (MediaStream | null)[] = [];
  const client = new VoiceClient((status) => statuses.push(status), (entry) => captions.push(entry),
    (error) => errors.push(error), s.element, (event) => emotions.push(event), (update) => diagnostics.push(update),
    (stream) => patientAudio.push(stream));
  cleanup(async () => { client.dispose(); await client.delivery; });
  return { ...s, client, errors, captions, statuses, emotions, diagnostics, patientAudio };
}

test("Mouth input receives only remote patient audio, never the user's microphone", async () => {
  const s = setup();
  await s.client.start("browser-key");
  assert.deepEqual(s.patientAudio, [], "local microphone acquisition is not mouth input");
  const remote = new MockStream();
  s.peer().ontrack?.({ track: remote.track, streams: [remote] });
  assert.equal(s.patientAudio[0], remote);
  assert.notEqual(s.patientAudio[0], s.stream);
  s.client.event({ type: "input_audio_buffer.speech_started" });
  assert.equal(s.patientAudio.length, 1, "user speech events do not select a stream");
  s.client.stop();
  assert.equal(s.patientAudio.at(-1), null, "Stop disconnects the mouth input immediately");
});

test("Live uses backend config, native WebRTC, and forwards only transcripts", async () => {
  const s = setup();
  await s.client.start("browser-key");
  assert.deepEqual(s.errors, []);
  assert.equal(s.requests.length, 2);
  assert.equal(s.requests[0].options.body, "{}");
  const direct = s.requests[1];
  assert.equal(direct.url, "https://api.openai.com/v1/live/sessions");
  assert.equal(new Headers(direct.options.headers).get("Authorization"), "Bearer browser-key");
  assert.equal(requestBody(direct).session?.instructions, "backend patient");
  assert.equal(requestBody(direct).transport?.sdp, "offer");
  assert.equal(s.peer().track, s.stream.track);
  assert.equal(s.peer().remoteDescription?.sdp, "answer");
  s.peer().ontrack?.({ track: s.stream.track, streams: [s.stream] });
  assert.equal(s.audio.srcObject, s.stream);
  s.peer().channel.receive({ type: "session.started" });
  s.peer().channel.receive({ type: "session.input_transcript.delta", delta: "Hello", start_ms: 0, end_ms: 100 });
  await s.client.flush();
  const first = requestBody(s.requests.at(-1)!).events?.[0];
  assert.ok(first?.type === "transcript");
  assert.equal(first.text, "Hello");
  s.client.stop();
  assert.ok(s.stream.track.stopped);
  assert.equal(s.audio.srcObject, null);
  assert.equal(s.peer().channel.sent[0].type, "session.close");
  s.peer().channel.receive({ type: "session.closed" });
  await s.client.delivery;
  const final = requestBody(s.requests.at(-1)!);
  assert.ok(final.close && final.events?.[0].type === "transcript" && final.events[0].final);
  assert.ok(s.peer().closed);
  for (const request of s.requests.filter((r) => r.url.startsWith("/api/"))) {
    assert.equal(request.options.credentials, "omit");
    assert.equal(new Headers(request.options.headers).get("Authorization"), null);
    assert.ok(!String(request.options.body).includes("browser-key"));
  }
});

test("Realtime uses direct SDP multipart with backend configuration", async () => {
  const s = setup({ provider: "openai_realtime" });
  await s.client.start("browser-key");
  assert.deepEqual(s.errors, []);
  const request = s.requests[1];
  assert.ok(request.url.endsWith("/realtime/calls"));
  assert.ok(request.options.body instanceof FormData);
  assert.equal(request.options.body.get("sdp"), "offer");
  const config = JSON.parse(String(request.options.body.get("session"))) as { instructions: string };
  assert.equal(config.instructions, "backend patient");
  s.client.event({ type: "session.created" });
  s.client.stop();
  await s.client.delivery;
  assert.ok(s.stream.track.stopped && s.peer().closed);
});

test("A training session is linked to the voice session request", async () => {
  const s = setup({ provider: "openai_realtime" });
  await s.client.start("browser-key", "c0ffee");
  assert.deepEqual(s.errors, []);
  assert.equal(s.requests[0].url, "/api/voice/sessions");
  assert.deepEqual(JSON.parse(String(s.requests[0].options.body)), { consultation_id: "c0ffee" });
  s.client.stop();
  await s.client.delivery;
});

test("Stop during permission releases late tracks without creating a session", async () => {
  const mic = deferred<MockStream>();
  const s = setup({ getUserMedia: () => mic.promise });
  const pending = s.client.start("browser-key");
  s.client.stop();
  mic.resolve(s.stream);
  await pending;
  assert.ok(s.stream.track.stopped && s.peer().closed);
  assert.equal(s.requests.length, 0);
});

test("Empty key is rejected before microphone access", async () => {
  const s = setup();
  await s.client.start("");
  assert.equal(s.errors.length, 1);
  assert.equal(s.createdPeer(), undefined);
  assert.equal(s.requests.length, 0);
});

test("Transcript failures do not block audio; final snapshot repairs history", async () => {
  const s = setup();
  await s.client.start("browser-key");
  s.client.event({ type: "session.started" });
  const failing: typeof fetch = async (input, options) => String(input).endsWith("/events")
    ? new Response(null, { status: 503 }) : s.fetcher(input, options);
  stubGlobal("fetch", failing);
  s.client.event({ type: "session.output_transcript.delta", delta: "A cough", start_ms: 0, end_ms: 300 });
  await s.client.flush();
  assert.equal(s.errors.length, 1);
  assert.equal(s.peer().closed, false);
  stubGlobal("fetch", s.fetcher);
  s.client.event({ type: "session.closed" });
  await s.client.delivery;
  const final = requestBody(s.requests.at(-1)!);
  assert.ok(final.close);
  const caption = final.events?.[0];
  assert.ok(caption?.type === "transcript");
  assert.equal(caption.text, "A cough");
});

test("Caption normalization preserves overlap and replaces partial Realtime text", () => {
  const n = new TranscriptNormalizer("gpt_live");
  const a = n.event({ type: "session.input_transcript.delta", delta: "I have", start_ms: 0, end_ms: 200 })[0];
  n.event({ type: "session.output_transcript.delta", delta: "Go on", start_ms: 100, end_ms: 300 });
  const b = n.event({ type: "session.input_transcript.delta", delta: " a cough", start_ms: 300, end_ms: 500 })[0];
  assert.equal(a.item_id, b.item_id);
  assert.equal(b.text, "I have a cough");
  const split = n.event({ type: "session.input_transcript.delta", delta: "Since Monday", start_ms: 1600, end_ms: 2000 });
  assert.ok(split[0].final);
  assert.notEqual(split[0].item_id, split[1].item_id);
  const r = new TranscriptNormalizer("openai_realtime");
  r.event({ type: "conversation.item.input_audio_transcription.delta", item_id: "u1", delta: "Hi" });
  const final = r.event({ type: "conversation.item.input_audio_transcription.completed", item_id: "u1", transcript: "Hi Alex" })[0];
  assert.equal(final.text, "Hi Alex");
  assert.ok(final.final);
});

test("Cookie persistence supports encoding, expiration, clearing and HTTPS", () => {
  stubGlobal("document", { cookie: "unrelated=value" });
  stubGlobal("window", { location: { protocol: "https:" } });
  saveApiKey("  sk-test+/=  ");
  assert.equal(readApiKey(), "sk-test+/=");
  assert.ok(document.cookie.includes("SameSite=Strict; Secure"));
  assert.ok(document.cookie.includes("Max-Age=2592000"));
  saveApiKey("");
  assert.equal(readApiKey(), "");
  assert.ok(document.cookie.includes("Max-Age=0"));
});

test("Unknown JSON boundaries reject malformed events and connection plans", () => {
  assert.throws(() => parseProviderEvent(null));
  assert.throws(() => parseSessionPlan({ session_id: "s1", provider: "wrong" }));
  assert.deepEqual(parseProviderEvent({ type: "future.event" }).type, "future.event");
});

test("Decisions run every two seconds, update UI events, sync, and stop with the session", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const s = setup();
  await s.client.start("browser-key");
  s.client.event({ type: "session.started" });
  s.client.event({ type: "session.input_transcript.delta", delta: "I am worried", start_ms: 0, end_ms: 200 });
  t.mock.timers.tick(1999);
  assert.equal(s.requests.filter((r) => r.url.endsWith("/decisions")).length, 0);
  t.mock.timers.tick(1);
  // Drain the asynchronous fetch/json work without advancing polling timers.
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(s.emotions[0].emotion, "sad");
  const direct = s.requests.find((r) => r.url.endsWith("/decisions"))!;
  assert.equal(new Headers(direct.options.headers).get("Authorization"), "Bearer browser-key");
  assert.equal(direct.options.credentials, "omit");
  await s.client.flush();
  assert.ok(requestBody(s.requests.at(-1)!).events?.some((event) => event.type === "emotion.updated"));
  t.mock.timers.tick(2000);
  assert.equal(s.requests.filter((r) => r.url.endsWith("/decisions")).length, 1);
  s.client.stop();
  t.mock.timers.tick(4000);
  assert.equal(s.requests.filter((r) => r.url.endsWith("/decisions")).length, 1);
  s.client.event({ type: "session.closed" });
  await s.client.delivery;
  assert.ok(requestBody(s.requests.at(-1)!).events?.some((event) => event.type === "emotion.updated"));
  for (const request of s.requests.filter((r) => r.url.startsWith("/api/"))) {
    assert.ok(!String(request.options.body).includes("browser-key"));
    assert.equal(new Headers(request.options.headers).get("Authorization"), null);
  }
});

test("Live consent calls persist once and continue only after all results and response completion", async () => {
  const s = setup();
  await s.client.start("browser-key", "consultation");
  s.client.event({ type: "session.started" });
  s.client.event({ type: "response.event", delegation_id: "d1", event: { type: "response.created", response: { id: "r1" } } });
  for (const action_id of ["left_hand", "xray"]) {
    const event = { type: "response.event", delegation_id: "d1", event: { type: "response.output_item.done", item: {
      type: "function_call" as const, call_id: `call-${action_id}`, name: "set_diagnostic_permission",
      arguments: JSON.stringify({ action_id, granted: true }),
    } } };
    s.client.event(event);
    s.client.event(event);
  }
  s.client.event({ type: "response.event", delegation_id: "d1", event: { type: "response.completed", response: { id: "r1", status: "completed" } } });
  assert.equal(s.peer().channel.sent.length, 0);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(s.diagnostics.length, 2);
  const requests = s.requests.filter((request) => request.url.endsWith("/diagnostics/permission"));
  assert.equal(requests.length, 2);
  assert.ok(requests.every((request) => !String(request.options.body).includes("browser-key")));
  assert.equal(s.peer().channel.sent.filter((command) => command.type === "response.item.create").length, 2);
  assert.equal(s.peer().channel.sent.at(-1)!.type, "response.create");
  s.client.event({ type: "response.event", delegation_id: "d1", event: { type: "response.completed", response: { id: "r1", status: "completed" } } });
  assert.equal(s.peer().channel.sent.filter((command) => command.type === "response.create").length, 1);
});

test("Realtime returns native tool results; malformed consent never unlocks an examination", async () => {
  const s = setup({ provider: "openai_realtime" });
  await s.client.start("browser-key", "consultation");
  s.client.event({ type: "session.created" });
  s.client.event({ type: "response.output_item.done", response_id: "r1", item: {
    type: "function_call", call_id: "good", name: "set_diagnostic_permission", arguments: '{"action_id":"ultrasound","granted":true}',
  } });
  s.client.event({ type: "response.done", response: { id: "r1", status: "completed" } });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(s.diagnostics[0].permissions.ultrasound, true);
  assert.equal(s.peer().channel.sent[0].type, "conversation.item.create");
  assert.equal(s.peer().channel.sent[1].type, "response.create");
  s.client.event({ type: "response.output_item.done", response_id: "r2", item: {
    type: "function_call", call_id: "bad", name: "set_diagnostic_permission", arguments: '{"action_id":"xray","granted":"yes"}',
  } });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(s.diagnostics.length, 1);
  assert.equal(s.requests.filter((request) => request.url.endsWith("/diagnostics/permission")).length, 1);
  const result = s.peer().channel.sent.at(-1)!;
  assert.ok(result.type === "conversation.item.create" && result.item.type === "function_call_output");
  assert.equal((JSON.parse(result.item.output) as { ok: boolean }).ok, false);
});

const deniedExamination: DiagnosticEvent = {
  type: "diagnostic", id: "attempt1", key: "diagnostic:attempt1", created_at: 1,
  action_id: "left_hand", label: "Examine left hand", kind: "body", status: "denied", images: [],
  message: "The doctor attempted to examine your left hand without asking. You are uncomfortable.",
  steering: "The doctor touched your left hand without consent. Express your discomfort naturally.",
};

test("Unapproved body attempts steer Live and affect Decisions even without new speech", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const s = setup();
  await s.client.start("browser-key", "consultation");
  s.client.event({ type: "session.started" });
  s.client.observeDiagnostic(deniedExamination);
  s.client.observeDiagnostic(deniedExamination);
  assert.equal(s.peer().channel.sent.length, 1);
  const steering = s.peer().channel.sent[0];
  assert.ok(steering.type === "session.instructions.append");
  assert.equal(steering.content, deniedExamination.steering);
  t.mock.timers.tick(2000);
  await new Promise<void>((resolve) => setImmediate(resolve));
  const decision = s.requests.find((request) => request.url.endsWith("/decisions"))!;
  const input = JSON.parse((JSON.parse(String(decision.options.body)) as { input: string }).input) as { simulation_events: string[] };
  assert.deepEqual(input.simulation_events, [deniedExamination.message]);
  assert.equal(s.captions.length, 0);
});

test("Realtime steering waits for ongoing speech to finish before requesting a response", async () => {
  const s = setup({ provider: "openai_realtime" });
  await s.client.start("browser-key");
  s.client.event({ type: "session.created" });
  s.client.event({ type: "response.created", response: { id: "r1" } });
  s.client.observeDiagnostic(deniedExamination);
  assert.equal(s.peer().channel.sent.length, 1);
  assert.equal(s.peer().channel.sent[0].type, "conversation.item.create");
  s.client.event({ type: "response.done", response: { id: "r1", status: "completed" } });
  assert.equal(s.peer().channel.sent[1].type, "response.create");
});

test("Permission results arriving after Stop cannot update the UI or resume a response", async () => {
  const s = setup();
  await s.client.start("browser-key", "consultation");
  s.client.event({ type: "session.started" });
  const pending = deferred<Response>();
  stubGlobal("fetch", (input: Parameters<typeof fetch>[0], options?: RequestInit) =>
    String(input).endsWith("/diagnostics/permission") ? pending.promise : s.fetcher(input, options));
  s.client.event({ type: "response.event", event: { type: "response.output_item.done", response_id: "r1", item: {
    type: "function_call", call_id: "late", name: "set_diagnostic_permission", arguments: '{"action_id":"left_hand","granted":true}',
  } } });
  s.client.stop();
  pending.resolve(Response.json({ permissions: { left_hand: true }, event: { ...deniedExamination, status: "approved" } }));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(s.diagnostics.length, 0);
  assert.equal(s.peer().channel.sent.filter((command) => command.type === "response.create").length, 0);
});

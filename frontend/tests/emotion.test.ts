import { strict as assert } from "node:assert";
import { test } from "node:test";
import { EmotionMonitor } from "../src/voice/emotion";
import type { Emotion, EmotionDecisionConfig, EmotionDecisionEvent, Transcript } from "../src/voice/protocol";
import { cleanup, deferred, emotionConfig, stubGlobal } from "./browser";

function setup(initialEmotion: Emotion | null = null, configuration: Partial<EmotionDecisionConfig> = {}) {
  const changes: EmotionDecisionEvent[] = [];
  const errors: string[] = [];
  const transcripts: Transcript[] = [];
  const requests: RequestInit[] = [];
  let result: unknown = { answers: [{ type: "choice", name: "patient_emotion", choice: "sad" }] };
  let status = 200;
  const fetcher: typeof fetch = async (input, options = {}) => {
    assert.equal(input, "https://api.openai.com/v1/decisions");
    requests.push(options);
    return Response.json(result, { status });
  };
  stubGlobal("fetch", fetcher);
  const monitor = new EmotionMonitor("browser-key", { ...emotionConfig, patient_text: "Alex, 42, coughing", initial_emotion: initialEmotion, ...configuration },
    () => transcripts, (event) => changes.push(event), (message) => errors.push(message));
  cleanup(() => monitor.stop());
  monitor.start();
  function text(text: string, id = "u1", role: "user" | "assistant" = "user") {
    const entry: Transcript = { type: "transcript", item_id: id, role, text, final: false, interrupted: false, sequence: 1 };
    const index = transcripts.findIndex((entry) => entry.item_id === id);
    if (index < 0) transcripts.push(entry); else transcripts[index] = entry;
  }
  return { monitor, changes, errors, transcripts, requests, text, fetcher,
    answer: (choice: string, probability?: number) => { result = { answers: [{ type: "choice", name: "patient_emotion", choice,
      ...(probability === undefined ? {} : { probabilities: [{ value: choice, probability }] }) }] }; },
    response: (body: unknown, code = 200) => { result = body; status = code; } };
}

test("Empty/unchanged text is skipped; patient context and partial speech are sent directly", async () => {
  const s = setup();
  await s.monitor.evaluate();
  assert.equal(s.requests.length, 0);
  s.text("Are you worried?");
  await s.monitor.evaluate();
  const request = s.requests[0];
  assert.equal(new Headers(request.headers).get("Authorization"), "Bearer browser-key");
  assert.equal(request.credentials, "omit");
  const body = JSON.parse(String(request.body)) as { model: string; input: string; questions: unknown[] };
  const input = JSON.parse(body.input) as { patient: string; previous_emotion: string | null; conversation: { speaker: string; partial: boolean }[] };
  assert.equal(body.model, "gpt-6-luna");
  assert.deepEqual(body.questions, [emotionConfig.question]);
  assert.equal(input.patient, "Alex, 42, coughing");
  assert.equal(input.previous_emotion, "neutral");
  assert.equal(input.conversation[0].speaker, "student");
  assert.equal(input.conversation[0].partial, true);
  await s.monitor.evaluate();
  assert.equal(s.requests.length, 1);
});

test("Only emotion changes emit events and previous emotion is preserved in context", async () => {
  const s = setup();
  s.text("I'm worried", "a1", "assistant");
  await s.monitor.evaluate();
  s.text("I'm still worried", "a1", "assistant");
  await s.monitor.evaluate();
  assert.equal(s.changes.length, 1);
  s.answer("happy");
  s.text("Thank you, that is reassuring", "a1", "assistant");
  await s.monitor.evaluate();
  assert.deepEqual(s.changes.map((event) => event.emotion), ["sad", "happy"]);
  assert.deepEqual(s.changes.map((event) => event.sequence), [1, 2]);
  const body = JSON.parse(String(s.requests[2].body)) as { input: string };
  assert.equal((JSON.parse(body.input) as { previous_emotion: string }).previous_emotion, "sad");
});

test("Ambiguous emotions keep the default face; clear evidence still triggers an expression", async () => {
  const s = setup("neutral", { min_emotion_probability: 0.8 });
  s.text("How long has the rash been there?");
  s.answer("nervous", 0.55);
  await s.monitor.evaluate();
  assert.deepEqual(s.changes, []);
  s.text("You are being ridiculous.");
  s.answer("angry", 0.94);
  await s.monitor.evaluate();
  assert.equal(s.changes[0].emotion, "angry");
});

test("Returning to neutral respects the hold timer and retries unchanged input after it expires", async (t) => {
  let now = 100000;
  t.mock.method(Date, "now", () => now);
  const s = setup("neutral", { min_emotion_probability: 0.8, min_dwell_ms: 8000 });
  s.text("That insult really upset me", "a1", "assistant");
  s.answer("angry", 0.95);
  await s.monitor.evaluate();
  s.text("Thank you for apologising. Let's carry on calmly.", "a1", "assistant");
  s.answer("neutral", 0.99);
  now += 7999;
  await s.monitor.evaluate();
  assert.deepEqual(s.changes.map((event) => event.emotion), ["angry"]);
  now += 1;
  await s.monitor.evaluate();
  assert.deepEqual(s.changes.map((event) => event.emotion), ["angry", "neutral"]);
});

test("Anger and pain can still interrupt the hold timer", async (t) => {
  t.mock.method(Date, "now", () => 100000);
  const s = setup("neutral", { min_dwell_ms: 8000 });
  for (const emotion of ["happy", "angry", "pain"]) {
    s.text(`Current feeling: ${emotion}`, "a1", "assistant");
    s.answer(emotion);
    await s.monitor.evaluate();
  }
  assert.deepEqual(s.changes.map((event) => event.emotion), ["happy", "angry", "pain"]);
});

test("Missing emotion probabilities conservatively retain the default when the evidence threshold is enabled", async () => {
  const s = setup("neutral", { min_emotion_probability: 0.8 });
  s.text("Hello");
  s.answer("surprised");
  await s.monitor.evaluate();
  assert.deepEqual(s.changes, []);
});

test("A resumed consultation starts with its saved emotion and does not emit a duplicate", async () => {
  const s = setup("sad");
  s.text("We were discussing my worries", "a1", "assistant");
  await s.monitor.evaluate();
  const body = JSON.parse(String(s.requests[0].body)) as { input: string };
  assert.equal((JSON.parse(body.input) as { previous_emotion: string }).previous_emotion, "sad");
  assert.equal(s.changes.length, 0);
  s.answer("happy");
  s.text("I feel reassured", "a1", "assistant");
  await s.monitor.evaluate();
  assert.equal(s.changes[0].emotion, "happy");
});

test("Failed/refused/invalid decisions retain the emotion, retry, and report once until recovery", async () => {
  const s = setup();
  s.text("Hello");
  s.response({ error: "denied" }, 403);
  await s.monitor.evaluate();
  s.response({ answers: [{ name: "patient_emotion", type: "refusal" }] });
  await s.monitor.evaluate();
  s.answer("bored");
  await s.monitor.evaluate();
  assert.equal(s.changes.length, 0);
  assert.equal(s.errors.length, 1);
  s.answer("happy");
  await s.monitor.evaluate();
  assert.equal(s.changes[0].emotion, "happy");
  assert.equal(s.requests.length, 4);
});

test("Requests never overlap and Stop aborts a pending decision and ignores its result", async () => {
  const s = setup();
  s.text("Hello");
  const pending = deferred<Response>();
  const requests: RequestInit[] = [];
  let calls = 0;
  stubGlobal("fetch", async (_input: unknown, options: RequestInit) => {
    calls++;
    requests.push(options);
    return pending.promise;
  });
  const evaluation = s.monitor.evaluate();
  await s.monitor.evaluate();
  assert.equal(calls, 1);
  s.monitor.stop();
  assert.equal(requests[0].signal?.aborted, true);
  pending.resolve(Response.json({ answers: [{ type: "choice", name: "patient_emotion", choice: "dead" }] }));
  await evaluation;
  assert.deepEqual(s.changes, []);
  assert.deepEqual(s.errors, []);
  await s.monitor.evaluate();
  assert.equal(calls, 1);
});

test("Repeated input costs are bounded to the latest 40 segments and 16,000 text characters", async () => {
  const s = setup();
  for (let i = 0; i < 50; i++) s.text(`${i}:` + "x".repeat(1000), `u${i}`);
  await s.monitor.evaluate();
  const body = JSON.parse(String(s.requests[0].body)) as { input: string };
  const input = JSON.parse(body.input) as { conversation: { text: string }[] };
  assert.ok(input.conversation.length <= 40);
  assert.equal(input.conversation.reduce((total, entry) => total + entry.text.length, 0), 16000);
  assert.ok(input.conversation.at(-1)!.text.startsWith("49:"));
});

test("Slow decisions time out and can be retried without stopping the conversation", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const s = setup();
  s.text("Hello");
  stubGlobal("fetch", (_input: unknown, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
    options.signal?.addEventListener("abort", () => reject(new DOMException("Timed out", "AbortError")), { once: true });
  }));
  const pending = s.monitor.evaluate();
  t.mock.timers.tick(8000);
  await pending;
  assert.equal(s.errors.length, 1);
  assert.equal(s.changes.length, 0);
  stubGlobal("fetch", s.fetcher);
  await s.monitor.evaluate();
  assert.equal(s.changes[0].emotion, "sad");
});

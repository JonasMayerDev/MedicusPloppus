import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { AudioIO, base64ToFloat32, pcmToBase64 } from '../.test-build/audio.js';
import { VoiceClient } from '../.test-build/client.js';

class FakeContext {
  static latest;
  constructor(options) {
    this.sampleRate = options.sampleRate;
    this.currentTime = 0;
    this.outputLatency = 0;
    this.state = 'running';
    this.destination = {};
    this.audioWorklet = { addModule: async () => {} };
    this.played = [];
    FakeContext.latest = this;
  }
  async resume() {}
  async close() { this.state = 'closed'; }
  createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  createBuffer(channels, samples, rate) {
    assert.equal(rate, 24000);
    const data = new Float32Array(samples);
    return { duration: samples / rate, getChannelData: () => data };
  }
  createBufferSource() {
    const source = { connect() {}, disconnect() {}, start(time) { this.startTime = time; }, stop() { this.stopped = true; } };
    this.played.push(source);
    return source;
  }
}

function setupAudio(getUserMedia) {
  globalThis.AudioContext = FakeContext;
  globalThis.AudioWorkletNode = class {
    port = { close() {} };
    connect() {}
    disconnect() {}
  };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia } } });
}

const pcm = (samples) => pcmToBase64(new ArrayBuffer(samples * 2));

test('PCM16 conversion preserves signed little-endian values', () => {
  const bytes = new Uint8Array([0, 128, 0, 0, 255, 127]);
  const result = base64ToFloat32(pcmToBase64(bytes.buffer));
  assert.deepEqual([...result], [-1, 0, 32767 / 32768]);
  assert.throws(() => base64ToFloat32('AQ=='), /Incomplete/);
});

test('worklet emits 100ms mono chunks, clamps samples and keeps output silent', () => {
  let Recorder;
  const sent = [];
  const context = vm.createContext({
    AudioWorkletProcessor: class { port = { postMessage: (buffer) => sent.push(buffer) }; },
    registerProcessor(name, processor) { assert.equal(name, 'pcm-recorder'); Recorder = processor; },
  });
  vm.runInContext(readFileSync(new URL('../public/pcm-recorder.worklet.js', import.meta.url), 'utf8'), context);
  const recorder = new Recorder();
  for (let i = 0; i < 18; i++) assert.equal(recorder.process([[new Float32Array(128).fill(2)]]), true);
  assert.equal(sent.length, 0);
  recorder.process([[new Float32Array(128).fill(-2)]]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].byteLength, 4800);
  const view = new DataView(sent[0]);
  assert.equal(view.getInt16(0, true), 32767);
  assert.equal(view.getInt16(4798, true), -32768);
});

test('playback schedules contiguous chunks; interruption reports actual played samples and flushes future audio', async () => {
  let stopped = false;
  setupAudio(async () => ({ getTracks: () => [{ stop() { stopped = true; } }], getAudioTracks: () => [] }));
  const audio = new AudioIO();
  await audio.start(() => {});
  audio.play('a1', 0, pcm(24000));
  audio.play('a1', 0, pcm(24000));
  audio.play('a2', 0, pcm(24000));
  const context = FakeContext.latest;
  assert.equal(context.played[1].startTime, 1.02);
  context.currentTime = 0.52;
  assert.deepEqual(audio.clear(), [
    { item_id: 'a1', content_index: 0, played_ms: 500 },
    { item_id: 'a2', content_index: 0, played_ms: 0 },
  ]);
  assert.ok(context.played.every((source) => source.stopped));
  assert.deepEqual(audio.clear(), []);
  audio.stop();
  audio.stop();
  assert.equal(stopped, true);
  assert.equal(context.state, 'closed');
});

test('fully heard audio is not truncated, and chunk gaps do not count as played speech', async () => {
  setupAudio(async () => ({ getTracks: () => [], getAudioTracks: () => [] }));
  const audio = new AudioIO();
  await audio.start(() => {});
  audio.play('a1', 0, pcm(2400));
  const context = FakeContext.latest;
  context.currentTime = 1;
  audio.play('a1', 0, pcm(24000));
  context.currentTime = 1.52;
  assert.equal(audio.clear()[0].played_ms, 600);
  audio.play('a2', 0, pcm(2400));
  context.currentTime = 3;
  assert.deepEqual(audio.clear(), []);
  audio.stop();
});

test('Stop while microphone permission is pending releases a late stream', async () => {
  let grant;
  let released = false;
  setupAudio(() => new Promise((resolve) => { grant = resolve; }));
  const audio = new AudioIO();
  const pending = audio.start(() => assert.fail('audio after stop'));
  await Promise.resolve();
  audio.stop();
  grant({ getTracks: () => [{ stop() { released = true; } }] });
  await pending;
  assert.equal(released, true);
  assert.equal(FakeContext.latest.state, 'closed');
});

class FakeSocket {
  static OPEN = 1;
  static latest;
  readyState = 1;
  bufferedAmount = 0;
  sent = [];
  constructor(url) { this.url = url; FakeSocket.latest = this; }
  send(raw) { this.sent.push(JSON.parse(raw)); }
  close() { this.readyState = 3; this.onclose?.(); }
  receive(event) { this.onmessage({ data: JSON.stringify(event) }); }
}

test('voice client waits for ready, acknowledges interruptions and closes audio/socket on Stop', async () => {
  let released = false;
  setupAudio(async () => ({ getTracks: () => [{ stop() { released = true; } }], getAudioTracks: () => [] }));
  globalThis.window = { location: { href: 'http://localhost:5173/', protocol: 'http:' } };
  globalThis.WebSocket = FakeSocket;
  const statuses = [];
  const client = new VoiceClient((status) => statuses.push(status), () => {}, assert.fail);
  await client.start();
  const socket = FakeSocket.latest;
  assert.equal(socket.url.href, 'ws://localhost:5173/ws/voice');
  socket.receive({ type: 'session.ready', sample_rate: 24000 });
  socket.receive({ type: 'audio.delta', item_id: 'a1', content_index: 0, audio: pcm(24000) });
  socket.receive({ type: 'playback.clear', interrupt_id: 'cut1' });
  assert.deepEqual(socket.sent[0], { type: 'playback.cleared', interrupt_id: 'cut1', items: [
    { item_id: 'a1', content_index: 0, played_ms: 0 },
  ] });
  client.stop();
  assert.equal(socket.sent.at(-1).type, 'stop');
  assert.equal(socket.readyState, 3);
  assert.equal(released, true);
  assert.deepEqual(statuses, ['connecting', 'listening', 'idle']);
});

test('unexpected backend close also releases the microphone', async () => {
  let released = false;
  setupAudio(async () => ({ getTracks: () => [{ stop() { released = true; } }], getAudioTracks: () => [] }));
  globalThis.WebSocket = FakeSocket;
  globalThis.window = { location: { href: 'http://localhost:5173/', protocol: 'http:' } };
  const errors = [];
  const client = new VoiceClient(() => {}, () => {}, (error) => errors.push(error));
  await client.start();
  FakeSocket.latest.close();
  assert.equal(released, true);
  assert.equal(errors.length, 1);
});

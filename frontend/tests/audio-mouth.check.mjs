import { AudioMouthDriver, audibleMouthOpening, mouthTarget, signalRms, smoothOpening } from "../src/voice/audioMouth.js";

function assert(condition, message) { if (!condition) throw new Error(message); }
const audible = { paused: false, muted: false, volume: 1, readyState: 4 };
assert(audibleMouthOpening(.8, audible) === .8, "Only audible patient playback opens the mouth");
for (const playback of [null, { ...audible, paused: true }, { ...audible, muted: true },
  { ...audible, volume: 0 }, { ...audible, readyState: 0 }]) {
  assert(audibleMouthOpening(.8, playback) === 0, "Paused, blocked or muted playback keeps the mouth still");
}
assert(signalRms(new Float32Array(32)) === 0, "Silence has no speech energy");
assert(signalRms(new Float32Array(32).fill(.2)) === 0, "DC microphone bias is removed");
assert(signalRms(new Float32Array([1, -1])) === 1, "RMS measurement");
assert(mouthTarget(.01, { floor: .02 }) === 0, "Noise floor closes the mouth");
assert(mouthTarget(.05, { sensitivity: 2 }) > mouthTarget(.05, { sensitivity: 1 }), "Sensitivity changes the opening");
assert(mouthTarget(4) === 1, "Loud audio cannot overshoot");
assert(smoothOpening(0, 1, .1) > .9, "Opening follows speech quickly");
let silence = 1;
for (let i = 0; i < 60; i++) silence = smoothOpening(silence, 0, 1 / 60);
assert(silence === 0, "Release settles exactly closed");
const oneStep = smoothOpening(0, 1, .1);
const twoSteps = smoothOpening(smoothOpening(0, 1, .05), 1, .05);
assert(Math.abs(oneStep - twoSteps) < 1e-9, "Smoothing is independent of frame rate");

let now = 0, id = 0, stoppedTracks = 0;
const scheduled = new Map();
globalThis.performance = { now: () => now };
globalThis.requestAnimationFrame = callback => { scheduled.set(++id, callback); return id; };
globalThis.cancelAnimationFrame = key => scheduled.delete(key);
function advance(time) {
  now = time;
  const callbacks = [...scheduled.values()]; scheduled.clear();
  for (const callback of callbacks) callback(now);
}
const node = () => ({ connect() {}, disconnect() { this.disconnected = true; } });
class Context {
  constructor() { this.state = "running"; this.destination = {}; this.fileSources = 0; }
  createAnalyser() { return Object.assign(node(), { getFloatTimeDomainData: data => data.forEach((_, i) => { data[i] = i % 2 ? .08 : -.08; }) }); }
  createGain() { return Object.assign(node(), { gain: { value: 1 } }); }
  createMediaStreamSource(stream) { this.input = stream; return node(); }
  createBufferSource() {
    this.fileSources++;
    return Object.assign(node(), { start() {}, stop() { this.stopped = true; } });
  }
  resume() { return Promise.resolve(); }
  close() { this.state = "closed"; return Promise.resolve(); }
  decodeAudioData() { return Promise.resolve({}); }
}
globalThis.AudioContext = Context;
let level;
const stream = { getTracks: () => [{ stop: () => stoppedTracks++ }] };
const driver = new AudioMouthDriver(value => { level = value; });
await driver.resume();
driver.attachStream(stream);
assert(driver.context.input === stream && driver.output.gain.value === 0, "Microphone/WebRTC stream is analyzed without duplicate playback");
advance(100);
assert(level.opening > .5, "Actual waveform drives the opening");
driver.dispose();
assert(stoppedTracks === 0, "Driver never stops externally owned WebRTC tracks");
assert(driver.context.state === "closed" && scheduled.size === 0 && level.opening === 0, "Stop releases the context, RAF and mouth");

let ended = false;
const player = new AudioMouthDriver(() => {});
await player.playFile(new ArrayBuffer(0), () => { ended = true; });
assert(player.output.gain.value === 1, "File analysis and audible playback share the graph");
const source = player.source;
source.onended();
assert(ended, "File end is reported");
player.dispose();
assert(source.stopped && source.onended === null, "Stop cancels file playback and callbacks");

const pending = new AudioMouthDriver(() => {});
let resolveDecode;
pending.context.decodeAudioData = () => new Promise(resolve => { resolveDecode = resolve; });
const decoding = pending.playFile(new ArrayBuffer(0), () => {});
pending.dispose(); resolveDecode({}); await decoding;
assert(pending.context.fileSources === 0, "Canceled file decoding must not start late playback");
console.log("Audio mouth checks passed: energy, noise, smoothing, MediaStream ownership, file playback and cancellation.");

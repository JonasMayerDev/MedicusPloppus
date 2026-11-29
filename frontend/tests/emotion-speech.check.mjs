import { EmotionSpeechController } from "../src/animation/emotionSpeech.js";
import { speechPoints } from "../src/animation/faceMorph.js";
const assert = (condition, message) => { if (!condition) throw new Error(message); };
let time = 0, nextId = 0, level = 0;
const frames = new Map();
globalThis.performance = { now: () => time };
globalThis.requestAnimationFrame = callback => { frames.set(++nextId, callback); return nextId; };
globalThis.cancelAnimationFrame = key => frames.delete(key);
function advance(now) {
  time = now; const callbacks = [...frames.values()]; frames.clear();
  callbacks.forEach(callback => callback(now));
}
const pose = x => ({ texture: {}, points: [[x, 0]] });
const a = { rest: pose(0), open: pose(.2) };
const b = { rest: pose(.4), open: pose(.6) };
const c = { rest: pose(.6), open: pose(.8) };
let draw, snapshots = 0, released = 0, draws = 0;
const renderer = {
  drawSpeech: (ar, ao, br, bo, emotion, opening) => {
    draw = { points: speechPoints(ar.points, ao.points, br.points, bo.points, emotion, opening), emotion, opening }; draws++;
  },
  snapshotSpeechPair: (from, to, emotion) => {
    snapshots++;
    return {
      rest: { points: speechPoints(from.rest.points, from.open.points, to.rest.points, to.open.points, emotion, 0), snapshot: true },
      open: { points: speechPoints(from.rest.points, from.open.points, to.rest.points, to.open.points, emotion, 1), snapshot: true },
    };
  },
  releaseSnapshot: frame => { if (frame.snapshot) released++; },
  prune() {},
};
const controller = new EmotionSpeechController(renderer, () => level);
controller.setTarget(a);
assert(draw.opening === 0 && frames.size === 0, "At rest there is no mouth animation or idle RAF");
controller.setActive(true); level = .7; advance(100);
assert(draw.opening === .7, "Patient audio drives speech");
controller.setTarget(b, 700); advance(450);
assert(draw.emotion === .5 && draw.opening === .7, "Speech continues during an emotion morph");
assert(Math.abs(draw.points[0][0] - .34) < 1e-9, "Geometry blends both emotion and opening axes");
level = .3; controller.tick(time);
const before = draw.points[0][0];
controller.setTarget(c, 700);
assert(snapshots === 1 && Math.abs(draw.points[0][0] - before) < 1e-9, "Interrupted emotions preserve the current speech geometry");
advance(1150);
assert(released === 2, "Interrupted rest/open snapshots are both released");
level = 0; advance(1200);
assert(draw.opening === 0, "Silence restores the resting state");
const count = draws; advance(1250); advance(1300);
assert(draws === count, "Steady silence does not redraw the GPU");
level = .9; controller.setActive(false);
assert(draw.opening === 0 && frames.size === 0, "Stop gates speech even with stale nonzero audio level");
controller.setTarget(a, 0);
assert(draw.points[0][0] === 0, "Reduced motion switches directly");
controller.dispose(); assert(frames.size === 0, "Unmount cancels pending animation");
console.log("Combined emotion/speech checks passed: remote opening, concurrent morphs, interruption, silence and cleanup.");

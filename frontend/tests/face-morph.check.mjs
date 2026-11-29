// Framework-free checks: node tests/face-morph.check.mjs (also runs with gjs -m).
import { compatibleMeshes, easeMorph, FaceMorphRenderer, interpolatePoints, validateMesh } from "../src/animation/faceMorph.js";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function rejects(value) {
  let failed = false;
  try { validateMesh(value); } catch { failed = true; }
  assert(failed, "Malformed mesh must be rejected");
}
const mesh = { version: 1, topology: "test", width: 320, height: 360,
  points: [[0, 0], [1, 0], [0, 1]], triangles: [[0, 1, 2]] };
assert(validateMesh(mesh) === mesh, "Valid mesh must pass");
for (const bad of [null, {}, { ...mesh, points: [[NaN, 0], [1, 0], [0, 1]] },
  { ...mesh, triangles: [[0, 1, 99]] }, { ...mesh, triangles: [[0, 2, 1]] },
  { ...mesh, triangles: [[0, 0, 1]] }, { ...mesh, width: -1 }]) rejects(bad);
assert(!compatibleMeshes(mesh, { ...mesh, topology: "other" }), "Unrelated topologies must not mix");
assert(!compatibleMeshes(mesh, { ...mesh, width: 640 }), "Unrelated framing must not mix");
assert(easeMorph(0) === 0 && easeMorph(1) === 1 && easeMorph(.5) === .5, "Easing endpoints");
const halfway = interpolatePoints([[.1, .2]], [[.5, .8]], .5)[0];
assert(Math.abs(halfway[0] - .3) < 1e-9 && halfway[1] === .5, "Intermediate feature positions");
assert(interpolatePoints([[0, 0]], [[1, 1]], 2)[0][0] === 1, "Clamp overshoot");

// Exercise the actual GPU resource/transition controller with a minimal WebGL double.
let now = 0;
let id = 0;
let scheduled = new Map();
globalThis.performance = { now: () => now };
globalThis.requestAnimationFrame = callback => { scheduled.set(++id, callback); return id; };
globalThis.cancelAnimationFrame = key => scheduled.delete(key);
function advance(time) {
  now = time;
  const callbacks = [...scheduled.values()];
  scheduled.clear();
  for (const callback of callbacks) callback(now);
}
let nextTexture = 0;
const liveTextures = new Set();
let drawCount = 0;
const gl = new Proxy({
  createShader: () => ({}), createProgram: () => ({}), createBuffer: () => ({}),
  getShaderParameter: () => true, getProgramParameter: () => true,
  getAttribLocation: () => 0, getUniformLocation: () => ({}),
  createTexture: () => { const t = ++nextTexture; liveTextures.add(t); return t; },
  deleteTexture: t => liveTextures.delete(t), drawArrays: () => { drawCount++; },
}, { get: (target, name) => target[name] ?? (() => {}) });
const canvas = { getContext: () => gl, width: 0, height: 0 };
const renderer = new FaceMorphRenderer(canvas, { naturalWidth: 320, naturalHeight: 360 }, mesh);
const makeFrame = points => ({ texture: renderer.texture({}), points });
const a = makeFrame(mesh.points);
const b = makeFrame([[.1, 0], [1, .1], [0, 1]]);
const c = makeFrame([[.2, 0], [1, .2], [0, 1]]);
renderer.transition(a);
assert(scheduled.size === 0 && drawCount === 1, "Initial/resting pose draws once");
renderer.transition(b, 700);
advance(350);
renderer.transition(c, 700);
assert(renderer.animation.from.snapshot, "Interrupted morph starts from its current appearance");
assert(Math.abs(renderer.animation.from.points[0][0] - .05) < 1e-9, "Interrupted geometry is continuous");
advance(1050);
assert(renderer.current === c && scheduled.size === 0, "Retargeted morph settles and stops rendering");
assert(liveTextures.size === 3, "Transient snapshot texture is released");
renderer.transition(a, 0);
assert(renderer.current === a && scheduled.size === 0, "Reduced motion switches immediately");
renderer.transition(b, 700);
renderer.dispose();
assert(scheduled.size === 0 && liveTextures.size === 0, "Unmount cancels frames and frees textures");
console.log("Face morph checks passed: metadata, interpolation, interruption, reduced motion and cleanup.");

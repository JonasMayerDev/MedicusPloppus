// Runtime-only mesh morphing. All landmark extraction/topology lives in sidecar JSON.
// This module deliberately has no framework or inference dependencies.
export function validateMesh(value) {
  if (!value || value.version !== 1 || typeof value.topology !== "string"
      || !Number.isInteger(value.width) || !Number.isInteger(value.height)
      || value.width < 1 || value.height < 1 || value.width > 8192 || value.height > 8192
      || !Array.isArray(value.points) || value.points.length < 3 || value.points.length > 2000
      || !value.points.every(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isFinite(n) && n >= 0 && n <= 1))
      || !Array.isArray(value.triangles) || !value.triangles.length || value.triangles.length > 8000
      || !value.triangles.every(t => Array.isArray(t) && t.length === 3 && new Set(t).size === 3
        && t.every(i => Number.isInteger(i) && i >= 0 && i < value.points.length))
      || (value.mask && (typeof value.mask.path !== "string" || value.mask.path.length > 10000
        || !Number.isFinite(value.mask.feather) || value.mask.feather < 0 || value.mask.feather > 100))) {
    throw new Error("Invalid portrait morph metadata");
  }
  for (const [a, b, c] of value.triangles.map(t => t.map(i => value.points[i]))) {
    if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 1e-12) {
      throw new Error("Folded portrait mesh");
    }
  }
  return value;
}

export function compatibleMeshes(a, b) {
  return a.topology === b.topology && a.width === b.width && a.height === b.height
    && a.points.length === b.points.length && JSON.stringify(a.triangles) === JSON.stringify(b.triangles);
}

export function interpolatePoints(a, b, progress) {
  const t = Math.max(0, Math.min(1, progress));
  return a.map((p, i) => [p[0] + (b[i][0] - p[0]) * t, p[1] + (b[i][1] - p[1]) * t]);
}

export function easeMorph(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

// Share decoded images and small metadata across main/inset views. Never fetch models.
const assets = new Map();
function cached(key, make) {
  if (!assets.has(key)) {
    const promise = make().catch(error => { assets.delete(key); throw error; });
    assets.set(key, promise);
    if (assets.size > 40) assets.delete(assets.keys().next().value);
  }
  return assets.get(key);
}

export function loadPortrait(url) {
  return cached(`image:${url}`, () => new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load portrait"));
    img.src = url;
  }));
}

export function loadMesh(url) {
  return cached(`mesh:${url}`, async () => {
    const response = await fetch(url, { credentials: "omit" });
    if (!response.ok) throw new Error("Could not load portrait landmarks");
    return validateMesh(await response.json());
  });
}

const VERTEX = `
attribute vec2 position;
attribute vec2 sourceA;
attribute vec2 sourceB;
varying vec2 uvA;
varying vec2 uvB;
void main() {
  gl_Position = vec4(position.x * 2.0 - 1.0, 1.0 - position.y * 2.0, 0.0, 1.0);
  uvA = sourceA;
  uvB = sourceB;
}`;
const FRAGMENT = `
precision mediump float;
uniform sampler2D imageA;
uniform sampler2D imageB;
uniform float progress;
varying vec2 uvA;
varying vec2 uvB;
void main() {
  gl_FragColor = mix(texture2D(imageA, uvA), texture2D(imageB, uvB), progress);
}`;

function shader(gl, kind, source) {
  const result = gl.createShader(kind);
  if (!result) throw new Error("Could not create morph shader");
  gl.shaderSource(result, source);
  gl.compileShader(result);
  if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) {
    gl.deleteShader(result);
    throw new Error("Could not compile morph shader");
  }
  return result;
}

/** Piecewise affine texture warps: both faces meet at the same intermediate mesh. */
export class FaceMorphRenderer {
  constructor(canvas, base, mesh) {
    this.canvas = canvas;
    this.mesh = mesh;
    this.disposed = false;
    this.frameId = 0;
    this.animation = null;
    this.current = null;
    this.textures = new Set();
    this.prepared = new Map();
    if (base.naturalWidth !== mesh.width || base.naturalHeight !== mesh.height) throw new Error("Portrait size changed");
    // Limit GPU texture memory; render once at rest and only on RAF during transitions.
    const scale = Math.min(1, 1024 / Math.max(mesh.width, mesh.height));
    canvas.width = Math.round(mesh.width * scale);
    canvas.height = Math.round(mesh.height * scale);
    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true, depth: false });
    if (!gl) throw new Error("WebGL unavailable");
    this.gl = gl;
    this.program = gl.createProgram();
    this.shaders = [shader(gl, gl.VERTEX_SHADER, VERTEX), shader(gl, gl.FRAGMENT_SHADER, FRAGMENT)];
    for (const item of this.shaders) gl.attachShader(this.program, item);
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) { this.dispose(); throw new Error("Could not link morph shader"); }
    gl.useProgram(this.program);
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (const [i, name] of ["position", "sourceA", "sourceB"].entries()) {
      const location = gl.getAttribLocation(this.program, name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 24, i * 8);
    }
    gl.uniform1i(gl.getUniformLocation(this.program, "imageA"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "imageB"), 1);
    this.progressUniform = gl.getUniformLocation(this.program, "progress");
    this.vertices = new Float32Array(mesh.triangles.length * 3 * 6);
    this.base = base;
  }

  texture(source) {
    const gl = this.gl;
    const texture = gl.createTexture();
    if (!texture) throw new Error("Could not allocate portrait texture");
    this.textures.add(texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return texture;
  }

  prepare(url, image, mesh) {
    if (this.disposed) throw new Error("Morph renderer disposed");
    if (!compatibleMeshes(this.mesh, mesh) || image.naturalWidth !== mesh.width || image.naturalHeight !== mesh.height) {
      throw new Error("Portrait and morph mesh do not match");
    }
    if (this.prepared.has(url)) return this.prepared.get(url);
    const canvas = document.createElement("canvas");
    canvas.width = this.canvas.width;
    canvas.height = this.canvas.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    if (mesh.mask) {
      // Reuse exactly the same feathered face mask for all expressions.
      ctx.scale(canvas.width / mesh.width, canvas.height / mesh.height);
      ctx.fillStyle = "white";
      ctx.filter = `blur(${mesh.mask.feather}px)`;
      ctx.fill(new Path2D(mesh.mask.path));
      ctx.filter = "none";
      ctx.globalCompositeOperation = "source-in";
      ctx.drawImage(image, 0, 0);
      ctx.globalCompositeOperation = "destination-over";
      ctx.drawImage(this.base, 0, 0);
    } else {
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    }
    const frame = { texture: this.texture(canvas), points: mesh.points };
    this.prepared.set(url, frame);
    return frame;
  }

  draw(a, b, progress) {
    const gl = this.gl;
    const points = interpolatePoints(a.points, b.points, progress);
    let offset = 0;
    for (const triangle of this.mesh.triangles) {
      for (const i of triangle) {
        this.vertices.set([...points[i], ...a.points[i], ...b.points[i]], offset);
        offset += 6;
      }
    }
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertices, gl.DYNAMIC_DRAW);
    for (const [unit, frame] of [[0, a], [1, b]]) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, frame.texture);
    }
    gl.uniform1f(this.progressUniform, progress);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, this.vertices.length / 6);
    return points;
  }

  releaseSnapshot(frame) {
    if (frame?.snapshot) {
      this.gl.deleteTexture(frame.texture);
      this.textures.delete(frame.texture);
    }
  }

  transition(target, duration = 700) {
    if (this.disposed) return;
    cancelAnimationFrame(this.frameId);
    // Capture the current warped result when an expression changes mid-transition.
    if (this.animation) {
      const { from, to, start, duration: previousDuration } = this.animation;
      const t = easeMorph((performance.now() - start) / previousDuration);
      const points = this.draw(from, to, t);
      this.current = { texture: this.texture(this.canvas), points, snapshot: true };
      this.releaseSnapshot(from);
      this.animation = null;
    }
    if (!this.current || duration <= 0 || this.current === target) {
      this.releaseSnapshot(this.current);
      this.current = target;
      this.draw(target, target, 1);
      return;
    }
    const from = this.current;
    const start = performance.now();
    this.animation = { from, to: target, start, duration };
    const tick = now => {
      if (this.disposed) return;
      const raw = Math.min(1, (now - start) / duration);
      this.draw(from, target, easeMorph(raw));
      if (raw < 1) this.frameId = requestAnimationFrame(tick);
      else {
        this.releaseSnapshot(from);
        this.current = target;
        this.animation = null;
        // Keep only a few GPU textures, even when cycling all emotions.
        for (const [key, value] of this.prepared) {
          if (this.prepared.size <= 4) break;
          if (value === target) continue;
          this.gl.deleteTexture(value.texture);
          this.textures.delete(value.texture);
          this.prepared.delete(key);
        }
      }
    };
    this.frameId = requestAnimationFrame(tick);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    if (!this.gl) return;
    for (const texture of this.textures) this.gl.deleteTexture(texture);
    this.textures.clear();
    this.prepared.clear();
    if (this.buffer) this.gl.deleteBuffer(this.buffer);
    if (this.program) this.gl.deleteProgram(this.program);
    for (const item of this.shaders ?? []) this.gl.deleteShader(item);
  }
}

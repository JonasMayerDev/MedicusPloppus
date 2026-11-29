// Reusable audio -> opening driver. A MediaStream can come from getUserMedia or
// a remote WebRTC track. The caller owns streams; this class never stops tracks.
const clamp = value => Math.min(1, Math.max(0, value));

export function audibleMouthOpening(opening, playback) {
  return playback && !playback.paused && !playback.muted && playback.volume > 0 && playback.readyState >= 2
    ? clamp(opening) : 0;
}

export function signalRms(samples) {
  if (!samples.length) return 0;
  let sum = 0, squares = 0;
  for (const sample of samples) { sum += sample; squares += sample * sample; }
  // Remove DC offset so a constant microphone bias cannot hold the mouth open.
  return Math.sqrt(Math.max(0, squares / samples.length - (sum / samples.length) ** 2));
}

export function mouthTarget(rms, { floor = .012, sensitivity = 1 } = {}) {
  return Math.pow(clamp((rms - floor) * sensitivity * 10), .65);
}

export function smoothOpening(previous, target, elapsedSeconds) {
  const time = target > previous ? .035 : .09;
  const level = previous + (target - previous) * (1 - Math.exp(-Math.max(0, elapsedSeconds) / time));
  return target === 0 && level < .002 ? 0 : clamp(level);
}

export class AudioMouthDriver {
  constructor(onLevel, options = {}) {
    this.context = new AudioContext();
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 1024;
    this.samples = new Float32Array(this.analyser.fftSize);
    this.output = this.context.createGain();
    this.output.gain.value = 0;
    this.analyser.connect(this.output);
    this.output.connect(this.context.destination);
    this.onLevel = onLevel;
    this.options = options;
    this.opening = 0;
    this.frame = 0;
    this.disposed = false;
    this.source = null;
  }

  setOptions(options) { this.options = options; }
  async resume() { if (!this.disposed) await this.context.resume(); }

  attachStream(stream) {
    if (this.disposed) throw new Error("Audio driver disposed");
    if (this.sourceStream === stream) return;
    if (this.source) {
      if ("stop" in this.source) throw new Error("Audio file already attached");
      this.source.disconnect();
      cancelAnimationFrame(this.frame);
    }
    this.sourceStream = stream;
    this.source = this.context.createMediaStreamSource(stream);
    this.source.connect(this.analyser);
    // Analysis is a silent side branch. Existing WebRTC playback stays independent.
    this.output.gain.value = 0;
    this.run();
  }

  async playFile(data, onEnded) {
    if (this.disposed) return;
    const buffer = await this.context.decodeAudioData(data);
    if (this.disposed) return;
    if (this.source) throw new Error("Audio source already attached");
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser);
    this.source = source;
    this.output.gain.value = 1;
    source.onended = () => { if (!this.disposed) onEnded(); };
    source.start();
    this.run();
  }

  run() {
    let previous = performance.now();
    const tick = now => {
      if (this.disposed) return;
      this.analyser.getFloatTimeDomainData(this.samples);
      const rms = signalRms(this.samples);
      const target = this.context.state === "running" ? mouthTarget(rms, this.options) : 0;
      this.opening = smoothOpening(this.opening, target, Math.min(.1, Math.max(0, (now - previous) / 1000)));
      previous = now;
      this.onLevel({ opening: this.opening, rms });
      if (!this.disposed) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    if (this.source) {
      if ("stop" in this.source) {
        this.source.onended = null;
        try { this.source.stop(); } catch { /* Already ended. */ }
      }
      this.source.disconnect();
    }
    this.analyser.disconnect();
    this.output.disconnect();
    if (this.context.state !== "closed") void this.context.close().catch(() => {});
    this.onLevel({ opening: 0, rms: 0 });
  }
}

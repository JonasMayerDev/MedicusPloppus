import { easeMorph } from "./faceMorph.js";

// Emotion and speech are independent axes. A frame blends the rest/open states
// of both emotions, so an emotion change never freezes speech articulation.
export class EmotionSpeechController {
  constructor(renderer, readOpening, onError = () => {}) {
    this.renderer = renderer;
    this.readOpening = readOpening;
    this.onError = onError;
    this.current = null;
    this.change = null;
    this.active = false;
    this.disposed = false;
    this.frame = 0;
    this.dirty = true;
    this.previousOpening = -1;
  }

  release(pair) {
    if (!pair) return;
    this.renderer.releaseSnapshot(pair.rest);
    if (pair.open !== pair.rest) this.renderer.releaseSnapshot(pair.open);
  }

  setTarget(target, duration = 700) {
    if (this.disposed) return;
    if (this.change) {
      const previous = this.change;
      const t = easeMorph((performance.now() - previous.start) / previous.duration);
      this.current = this.renderer.snapshotSpeechPair(previous.from, previous.to, t);
      this.release(previous.from);
      this.change = null;
    }
    if (!this.current || duration <= 0) {
      this.release(this.current);
      this.current = target;
      this.renderer.prune([target.rest, target.open]);
    } else if (this.current.rest !== target.rest || this.current.open !== target.open) {
      this.change = { from: this.current, to: target, start: performance.now(), duration };
    }
    this.dirty = true;
    this.tick(performance.now());
  }

  setActive(active) {
    if (this.disposed) return;
    this.active = active;
    this.dirty = true;
    this.tick(performance.now());
  }

  tick(now) {
    if (this.disposed) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (!this.current) return;
    try {
      const opening = this.active ? Math.max(0, Math.min(1, this.readOpening())) : 0;
      const change = this.change;
      const from = change?.from ?? this.current;
      const to = change?.to ?? this.current;
      const raw = change ? Math.min(1, Math.max(0, (now - change.start) / change.duration)) : 1;
      if (this.dirty || change || (opening === 0 && this.previousOpening !== 0)
          || Math.abs(opening - this.previousOpening) > .001) {
        this.renderer.drawSpeech(from.rest, from.open, to.rest, to.open, easeMorph(raw), opening);
        this.previousOpening = opening;
        this.dirty = false;
      }
      if (change && raw === 1) {
        this.release(change.from);
        this.current = change.to;
        this.change = null;
        this.renderer.prune([change.to.rest, change.to.open]);
      }
      if (this.active || this.change) this.frame = requestAnimationFrame(time => this.tick(time));
    } catch (error) {
      this.dispose();
      this.onError(error);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.release(this.change?.from ?? this.current);
    this.change = null;
    this.current = null;
  }
}

// PCM conversion and Web Audio queue adapted from xAI voice-agent-web.
// Uses a fixed 24 kHz context, scheduled playback and explicit played-time tracking.
import type { PlaybackReport } from "./protocol";

export const SAMPLE_RATE = 24000;

export function pcmToBase64(pcm: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(pcm)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToFloat32(audio: string): Float32Array {
  const binary = atob(audio);
  if (binary.length % 2) throw new Error("Incomplete PCM16 audio");
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(bytes.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
  return samples;
}

type Part = { item_id: string; content_index: number; spans: { start: number; duration: number }[] };

export class AudioIO {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private recorder: AudioWorkletNode | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  private parts = new Map<string, Part>();
  private nextTime = 0;
  private stopped = false;

  async start(onAudio: (audio: string) => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Mikrofonzugriff benötigt HTTPS oder localhost.");
    }
    // Create and resume directly in the Start click's user activation.
    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: "interactive" });
    this.context = context;
    await context.resume();
    if (this.stopped) return;
    if (context.sampleRate !== SAMPLE_RATE) throw new Error("24-kHz-Audio wird nicht unterstützt.");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, sampleRate: SAMPLE_RATE, echoCancellation: true,
        noiseSuppression: true, autoGainControl: true },
    });
    // Stop may happen while the permission dialog is still open.
    if (this.stopped) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.stream = stream;
    stream.getAudioTracks().forEach((track) => {
      track.onended = () => { if (!this.stopped) this.onCaptureEnded?.(); };
    });
    await context.audioWorklet.addModule("/pcm-recorder.worklet.js");
    if (this.stopped) return;
    this.source = context.createMediaStreamSource(stream);
    this.recorder = new AudioWorkletNode(context, "pcm-recorder");
    this.recorder.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      if (!this.stopped) onAudio(pcmToBase64(event.data));
    };
    this.source.connect(this.recorder);
    this.recorder.connect(context.destination);
  }

  onCaptureEnded?: () => void;

  play(item_id: string, content_index: number, audio: string): void {
    const context = this.context;
    if (!context || this.stopped) return;
    const samples = base64ToFloat32(audio);
    if (!samples.length) return;
    const now = context.currentTime;
    // Forget completed older parts; preserve the current item across chunk gaps.
    const key = `${item_id}:${content_index}`;
    for (const [id, part] of this.parts) {
      const last = part.spans.at(-1)!;
      if (id !== key && last.start + last.duration < now - 1) this.parts.delete(id);
    }
    const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
    buffer.getChannelData(0).set(samples);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const start = Math.max(now + 0.02, this.nextTime);
    this.nextTime = start + buffer.duration;
    const part = this.parts.get(key) ?? { item_id, content_index, spans: [] };
    part.spans.push({ start, duration: buffer.duration });
    this.parts.set(key, part);
    this.sources.add(source);
    source.onended = () => { this.sources.delete(source); source.disconnect(); };
    source.start(start);
  }

  clear(): PlaybackReport[] {
    const context = this.context;
    // currentTime is the render clock; subtract device latency to estimate what
    // reached the listener. Gaps between chunks are excluded from played_ms.
    const audibleTime = context ? Math.max(0, context.currentTime - (context.outputLatency ?? context.baseLatency ?? 0)) : 0;
    const reports: PlaybackReport[] = [];
    for (const part of this.parts.values()) {
      const last = part.spans.at(-1)!;
      if (last.start + last.duration <= audibleTime) continue;
      const seconds = part.spans.reduce((sum, span) => sum + Math.max(0, Math.min(span.duration, audibleTime - span.start)), 0);
      reports.push({ item_id: part.item_id, content_index: part.content_index, played_ms: Math.floor(seconds * 1000) });
    }
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources.clear();
    this.parts.clear();
    this.nextTime = 0;
    return reports;
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.clear();
    if (this.recorder) {
      this.recorder.port.onmessage = null;
      this.recorder.port.close();
      this.recorder.disconnect();
    }
    this.source?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    if (this.context && this.context.state !== "closed") void this.context.close().catch(() => {});
    this.context = null;
    this.stream = null;
    this.source = null;
    this.recorder = null;
  }
}

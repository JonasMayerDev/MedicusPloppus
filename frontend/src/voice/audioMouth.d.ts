export type MouthOptions = { floor?: number; sensitivity?: number };
export type MouthLevel = { opening: number; rms: number };
export function audibleMouthOpening(opening: number,
  playback: Pick<HTMLMediaElement, "paused" | "muted" | "volume" | "readyState"> | null): number;
export function signalRms(samples: Float32Array): number;
export function mouthTarget(rms: number, options?: MouthOptions): number;
export function smoothOpening(previous: number, target: number, elapsedSeconds: number): number;
export class AudioMouthDriver {
  constructor(onLevel: (level: MouthLevel) => void, options?: MouthOptions);
  setOptions(options: MouthOptions): void;
  resume(): Promise<void>;
  attachStream(stream: MediaStream): void;
  playFile(data: ArrayBuffer, onEnded: () => void): Promise<void>;
  dispose(): void;
}

export type SpeechRegion = { cx: number; cy: number; rx: number; ry: number; featherStart: number };
export type MorphMesh = {
  version: 1;
  topology: string;
  width: number;
  height: number;
  points: [number, number][];
  triangles: [number, number, number][];
  mask?: { path: string; feather: number };
  speechRegion?: SpeechRegion;
  speechScope?: "face";
};
export type MorphFrame = { texture: WebGLTexture; points: [number, number][] };
export type SpeechPair = { rest: MorphFrame; open: MorphFrame };
export function validateMesh(value: unknown): MorphMesh;
export function compatibleMeshes(a: MorphMesh, b: MorphMesh): boolean;
export function interpolatePoints(a: [number, number][], b: [number, number][], progress: number): [number, number][];
export function easeMorph(t: number): number;
export function speechPoints(restA: [number, number][], openA: [number, number][], restB: [number, number][], openB: [number, number][], emotion: number, opening: number): [number, number][];
export function loadPortrait(url: string): Promise<HTMLImageElement>;
export function loadMesh(url: string): Promise<MorphMesh>;
export class FaceMorphRenderer {
  constructor(canvas: HTMLCanvasElement, base: HTMLImageElement, mesh: MorphMesh,
    options?: { region?: SpeechRegion; mask?: { path: string; feather: number } });
  prepare(url: string, image: HTMLImageElement, mesh: MorphMesh): MorphFrame;
  transition(target: MorphFrame, duration?: number): void;
  renderBlend(from: MorphFrame, to: MorphFrame, opening: number): void;
  drawSpeech(restA: MorphFrame, openA: MorphFrame, restB: MorphFrame, openB: MorphFrame, emotion: number, opening: number): [number, number][];
  snapshotSpeechPair(from: SpeechPair, to: SpeechPair, emotion: number): SpeechPair;
  releaseSnapshot(frame: MorphFrame): void;
  prune(keep: MorphFrame[], limit?: number): void;
  dispose(): void;
}

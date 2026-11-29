export type MorphMesh = {
  version: 1;
  topology: string;
  width: number;
  height: number;
  points: [number, number][];
  triangles: [number, number, number][];
  mask?: { path: string; feather: number };
};
export type MorphFrame = { texture: WebGLTexture; points: [number, number][] };
export function validateMesh(value: unknown): MorphMesh;
export function compatibleMeshes(a: MorphMesh, b: MorphMesh): boolean;
export function interpolatePoints(a: [number, number][], b: [number, number][], progress: number): [number, number][];
export function easeMorph(t: number): number;
export function loadPortrait(url: string): Promise<HTMLImageElement>;
export function loadMesh(url: string): Promise<MorphMesh>;
export class FaceMorphRenderer {
  constructor(canvas: HTMLCanvasElement, base: HTMLImageElement, mesh: MorphMesh);
  prepare(url: string, image: HTMLImageElement, mesh: MorphMesh): MorphFrame;
  transition(target: MorphFrame, duration?: number): void;
  dispose(): void;
}

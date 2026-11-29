import type { FaceMorphRenderer, SpeechPair } from "./faceMorph.js";
export class EmotionSpeechController {
  readonly disposed: boolean;
  constructor(renderer: FaceMorphRenderer, readOpening: () => number, onError?: (error: unknown) => void);
  setTarget(target: SpeechPair, duration?: number): void;
  setActive(active: boolean): void;
  dispose(): void;
}

import type { Transcript, VoiceStatus } from "./protocol";
export class VoiceClient {
  constructor(
    onStatus: (status: VoiceStatus) => void,
    onTranscript: (transcript: Transcript) => void,
    onError: (message: string) => void,
    audio: HTMLAudioElement,
  );
  start(apiKey: string): Promise<void>;
  stop(): void;
  dispose(): void;
}

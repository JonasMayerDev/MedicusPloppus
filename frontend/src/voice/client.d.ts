import type { Transcript, VoiceStatus } from "./protocol";
import type { PatientSettings } from "../patient/types";
export class VoiceClient {
  constructor(
    onStatus: (status: VoiceStatus) => void,
    onTranscript: (transcript: Transcript) => void,
    onError: (message: string) => void,
    audio: HTMLAudioElement,
  );
  start(apiKey: string, patient?: PatientSettings | null): Promise<void>;
  stop(): void;
  dispose(): void;
}

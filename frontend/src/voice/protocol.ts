export type Transcript = {
  type: "transcript";
  item_id: string;
  role: "user" | "assistant";
  text: string;
  final: boolean;
  interrupted: boolean;
  sequence: number;
};
export type VoiceStatus = "idle" | "connecting" | "listening" | "speaking" | "stopping";

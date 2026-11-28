export type Transcript = {
  type: "transcript";
  item_id: string;
  role: "user" | "assistant";
  text: string;
  final: boolean;
  interrupted: boolean;
};

export type ServerEvent =
  | { type: "session.ready"; session_id: string; sample_rate: number }
  | { type: "audio.delta"; item_id: string; content_index: number; audio: string }
  | { type: "playback.clear"; interrupt_id: string }
  | { type: "speech.started"; item_id: string }
  | { type: "speech.stopped" }
  | { type: "error"; message: string }
  | Transcript;

export type PlaybackReport = { item_id: string; content_index: number; played_ms: number };
export type ClientEvent =
  | { type: "audio.append"; audio: string }
  | { type: "playback.cleared"; interrupt_id: string; items: PlaybackReport[] }
  | { type: "stop" };

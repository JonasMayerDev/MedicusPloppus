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

export type Provider = "gpt_live" | "openai_realtime";
export type Role = Transcript["role"];
export type Timer = ReturnType<typeof setTimeout>;

export type EventSelector = { type: string; response_event?: string };
export type LiveSessionConfig = {
  model: string;
  store?: boolean;
  instructions?: string;
  audio?: { output?: { voice?: string } };
  delegation?: {
    type: "responses";
    responses: { model: string; instructions?: string; max_output_tokens?: number; tools?: unknown[] };
  };
  client?: {
    data_channel?: {
      allowed_client_events?: "all" | string[];
      allowed_server_events?: "all" | EventSelector[];
    };
  };
};

export type RealtimeSessionConfig = {
  type: "realtime";
  model: string;
  instructions: string;
  output_modalities: ["audio"];
  audio: {
    input: {
      transcription: { model: string };
      turn_detection: {
        type: "server_vad"; threshold: number; prefix_padding_ms: number;
        silence_duration_ms: number; create_response: boolean; interrupt_response: boolean;
      };
    };
    output: { voice: string };
  };
};

export type SessionPlan = {
  session_id: string;
} & (
  | { provider: "gpt_live"; connection: { type: "live_direct"; url: string; session: LiveSessionConfig } }
  | { provider: "openai_realtime"; connection: { type: "realtime_direct"; url: string; session: RealtimeSessionConfig } }
);

// Only the fields consumed by the app are extracted from native JSON events.
// Other event types remain valid and are ignored by the event handlers.
export type ProviderEvent = {
  type: string;
  item_id?: string;
  delta?: string;
  transcript?: string;
  start_ms?: number;
  end_ms?: number;
  event?: { type: string };
  response?: { status: string };
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseProviderEvent(value: unknown): ProviderEvent {
  if (!isRecord(value) || typeof value.type !== "string") throw new Error("Invalid provider event");
  return {
    type: value.type,
    item_id: typeof value.item_id === "string" ? value.item_id : undefined,
    delta: typeof value.delta === "string" ? value.delta : undefined,
    transcript: typeof value.transcript === "string" ? value.transcript : undefined,
    start_ms: typeof value.start_ms === "number" ? value.start_ms : undefined,
    end_ms: typeof value.end_ms === "number" ? value.end_ms : undefined,
    event: isRecord(value.event) && typeof value.event.type === "string" ? { type: value.event.type } : undefined,
    response: isRecord(value.response) && typeof value.response.status === "string" ? { status: value.response.status } : undefined,
  };
}

export function parseSessionPlan(value: unknown): SessionPlan {
  if (!isRecord(value) || typeof value.session_id !== "string" || !isRecord(value.connection)) {
    throw new Error("Invalid backend session plan");
  }
  const connection = value.connection;
  if (typeof connection.url !== "string" || !isRecord(connection.session) || typeof connection.session.model !== "string") {
    throw new Error("Invalid backend connection configuration");
  }
  if (value.provider === "gpt_live" && connection.type === "live_direct") {
    return { session_id: value.session_id, provider: "gpt_live", connection: {
      type: "live_direct", url: connection.url, session: connection.session as LiveSessionConfig,
    } };
  }
  if (value.provider === "openai_realtime" && connection.type === "realtime_direct") {
    return { session_id: value.session_id, provider: "openai_realtime", connection: {
      type: "realtime_direct", url: connection.url, session: connection.session as unknown as RealtimeSessionConfig,
    } };
  }
  throw new Error("Unknown voice provider");
}

export function parseSdpAnswer(value: unknown): string {
  if (!isRecord(value) || !isRecord(value.transport) || typeof value.transport.sdp !== "string" || !value.transport.sdp) {
    throw new Error("OpenAI hat keine SDP-Antwort geliefert.");
  }
  return value.transport.sdp;
}

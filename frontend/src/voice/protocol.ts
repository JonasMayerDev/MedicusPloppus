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
export const EMOTIONS = ["neutral", "happy", "sad", "angry", "fearful", "skeptical", "hopeful", "pain", "nervous", "surprised", "disappointed", "dead"] as const;
export type Emotion = typeof EMOTIONS[number];
export type EmotionDecisionEvent = {
  type: "emotion.updated";
  decision_id: string;
  model: string;
  emotion: Emotion;
  sequence: number;
};
export type SessionEvent = Transcript | EmotionDecisionEvent;
export type FunctionCall = { type: "function_call"; call_id: string; name: string; arguments: string };
export type FunctionTool = { type: "function"; name: string; description: string; parameters: Record<string, unknown>; strict?: boolean };
export type ProviderCommand =
  | { type: "session.close" | "response.create" }
  | { type: "session.instructions.append"; event_id: string; delegation_id: null; content: string }
  | { type: "response.item.create" | "conversation.item.create"; item:
      { type: "function_call_output"; call_id: string; output: string }
      | { type: "message"; role: "system"; content: { type: "input_text"; text: string }[] } };

export type EventSelector = { type: string; response_event?: string };
export type LiveSessionConfig = {
  model: string;
  store?: boolean;
  instructions?: string;
  audio?: { output?: { voice?: string } };
  delegation?: {
    type: "responses";
    responses: { model: string; instructions?: string; max_output_tokens?: number; tools?: FunctionTool[]; tool_choice?: "auto" };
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
  tools?: FunctionTool[];
  tool_choice?: "auto";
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

export type EmotionDecisionConfig = {
  model: string;
  interval_ms: number;
  patient_text: string;
  initial_emotion: Emotion | null;
  /** Minimum time between expressive moods; neutral recovery, anger and pain are exempt. */
  min_dwell_ms?: number;
  min_emotion_probability?: number;
  simulation_context?: string[];
  question: { type: "choice"; name: "patient_emotion"; instructions: string; choices: { value: Emotion; description: string }[] };
  /** Detects a spoken agreement to an examination, in case the voice model skips the consent tool. */
  consent_question?: { type: "choice"; name: "patient_consent"; instructions: string; choices: { value: string; description: string }[] };
};

export type SessionPlan = {
  session_id: string;
  emotion_decision: EmotionDecisionConfig;
} & (
  | { provider: "gpt_live"; connection: { type: "live_direct"; url: string; session: LiveSessionConfig } }
  | { provider: "openai_realtime"; connection: { type: "realtime_direct"; url: string; session: RealtimeSessionConfig } }
);

// Only the fields consumed by the app are extracted from native JSON events.
// Other event types remain valid and are ignored by the event handlers.
export type ResponseEvent = {
  type: string;
  response_id?: string;
  response?: { id?: string; status?: string };
  item?: FunctionCall;
};
export type ProviderEvent = ResponseEvent & {
  item_id?: string;
  delta?: string;
  transcript?: string;
  start_ms?: number;
  end_ms?: number;
  delegation_id?: string;
  event?: ResponseEvent;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseProviderEvent(value: unknown): ProviderEvent {
  if (!isRecord(value) || typeof value.type !== "string") throw new Error("Invalid provider event");
  return {
    ...parseResponseEvent(value),
    item_id: typeof value.item_id === "string" ? value.item_id : undefined,
    delta: typeof value.delta === "string" ? value.delta : undefined,
    transcript: typeof value.transcript === "string" ? value.transcript : undefined,
    start_ms: typeof value.start_ms === "number" ? value.start_ms : undefined,
    end_ms: typeof value.end_ms === "number" ? value.end_ms : undefined,
    delegation_id: typeof value.delegation_id === "string" ? value.delegation_id : undefined,
    event: isRecord(value.event) && typeof value.event.type === "string" ? parseResponseEvent(value.event) : undefined,
  };
}

function parseResponseEvent(value: Record<string, unknown>): ResponseEvent {
  const item = value.item;
  return {
    type: String(value.type),
    response_id: typeof value.response_id === "string" ? value.response_id : undefined,
    response: isRecord(value.response) ? {
      id: typeof value.response.id === "string" ? value.response.id : undefined,
      status: typeof value.response.status === "string" ? value.response.status : undefined,
    } : undefined,
    item: isRecord(item) && item.type === "function_call" && typeof item.call_id === "string"
      && typeof item.name === "string" && typeof item.arguments === "string" ? {
        type: "function_call", call_id: item.call_id, name: item.name, arguments: item.arguments,
      } : undefined,
  };
}

export function parseSessionPlan(value: unknown): SessionPlan {
  if (!isRecord(value) || typeof value.session_id !== "string" || !isRecord(value.connection)) {
    throw new Error("Invalid backend session plan");
  }
  const decision = value.emotion_decision;
  if (!isRecord(decision) || typeof decision.model !== "string" || !decision.model
      || typeof decision.patient_text !== "string"
      || (decision.simulation_context !== undefined && (!Array.isArray(decision.simulation_context)
        || !decision.simulation_context.every((entry: unknown) => typeof entry === "string")))
      || !(decision.initial_emotion === null || EMOTIONS.some((emotion) => emotion === decision.initial_emotion))
      || typeof decision.interval_ms !== "number" || !Number.isFinite(decision.interval_ms) || decision.interval_ms < 2000
      || !isRecord(decision.question) || decision.question.type !== "choice" || decision.question.name !== "patient_emotion"
      || typeof decision.question.instructions !== "string" || !Array.isArray(decision.question.choices)
      || decision.question.choices.length !== EMOTIONS.length) {
    throw new Error("Invalid backend emotion configuration");
  }
  const choices: unknown[] = decision.question.choices;
  if (!EMOTIONS.every((emotion) => choices.some((choice) =>
    isRecord(choice) && choice.value === emotion && typeof choice.description === "string"))) {
    throw new Error("Invalid backend emotion configuration");
  }
  const consent = decision.consent_question;
  if (consent !== undefined && (!isRecord(consent) || consent.type !== "choice" || consent.name !== "patient_consent"
      || typeof consent.instructions !== "string" || !Array.isArray(consent.choices)
      || !consent.choices.every((choice: unknown) => isRecord(choice) && typeof choice.value === "string"
        && typeof choice.description === "string"))) {
    throw new Error("Invalid backend consent configuration");
  }
  const emotion_decision = decision as unknown as EmotionDecisionConfig;
  const connection = value.connection;
  if (typeof connection.url !== "string" || !isRecord(connection.session) || typeof connection.session.model !== "string") {
    throw new Error("Invalid backend connection configuration");
  }
  if (value.provider === "gpt_live" && connection.type === "live_direct") {
    return { session_id: value.session_id, emotion_decision, provider: "gpt_live", connection: {
      type: "live_direct", url: connection.url, session: connection.session as LiveSessionConfig,
    } };
  }
  if (value.provider === "openai_realtime" && connection.type === "realtime_direct") {
    return { session_id: value.session_id, emotion_decision, provider: "openai_realtime", connection: {
      type: "realtime_direct", url: connection.url, session: connection.session as unknown as RealtimeSessionConfig,
    } };
  }
  throw new Error("Unknown voice provider");
}

export function parseSdpAnswer(value: unknown): string {
  if (!isRecord(value) || !isRecord(value.transport) || typeof value.transport.sdp !== "string" || !value.transport.sdp) {
    throw new Error("OpenAI returned no SDP answer.");
  }
  return value.transport.sdp;
}

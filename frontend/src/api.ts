// Typed access to the FastAPI consultation endpoints (backend/main.py).
import type { Emotion, EmotionDecisionEvent } from "./voice/protocol";
import type { DiagnosticAction, DiagnosticEvent, DiagnosticUpdate } from "./diagnostics";
export type ConsultationStatus = "in_conversation" | "diagnosis_pending" | "evaluation";

export type PatientAppearance = {
  body: string | null;
  face: string | null;
  emotions: Partial<Record<Emotion, string | null>>;
  morphs?: Partial<Record<"face" | Emotion, string>>;
  speech?: Partial<Record<"face" | Emotion, { image: string; morph: string }>>;
};
export type Persona = { id: string; name: string; age: number; summary: string; difficulty: number; gender?: "female" | "male" | null; appearance?: PatientAppearance };

export type TranscriptEntry = {
  key: string;
  role: "user" | "assistant";
  text: string;
  final: boolean;
  interrupted: boolean;
  created_at?: number;
};

export type ConsultationSummary = {
  id: string;
  title: string;
  doctor: string;
  persona_id: string;
  persona_name: string;
  status: ConsultationStatus;
  created_at: number;
  updated_at: number;
  elapsed_seconds: number;
  submitted_at: number | null;
};

export type Consultation = ConsultationSummary & {
  appearance?: PatientAppearance;
  persona?: Persona | null;
  transcript: TranscriptEntry[];
  emotion?: Emotion | null;
  emotion_events?: (EmotionDecisionEvent & { key: string })[];
  diagnostic_permissions?: Record<string, boolean>;
  diagnostic_events?: DiagnosticEvent[];
  diagnosis: string;
  next_steps: string;
  patient_left?: { reason: string; created_at: number } | null;
  evaluation?: Evaluation | null;
};

export type EvaluationFinding = {
  id: string; label: string; category: string; kind: "key" | "side"; difficulty: 1 | 2 | 3;
  points: number; earned: number; found: boolean; t: number | null; source: "conversation" | "examination";
};
export type EvaluationFactor = { score: number; comment: string; penalties?: { unconsented_examinations: number; patient_left: boolean } };
export type Evaluation = {
  version: number; overall: number; base: number; bonus: number; bonus_max: number;
  weights: { diagnosis: number; findings: number; factors: number };
  diagnosis: { expected: string; verdict: "correct" | "partial" | "differential" | "wrong"; score: number; comment: string };
  findings_score: number;
  key_points: { earned: number; total: number }; side_points: { earned: number; total: number };
  factors: { professionalism: EvaluationFactor; empathy: EvaluationFactor; speed: EvaluationFactor };
  summary: string;
  findings: EvaluationFinding[];
  timeline: {
    duration: number;
    progress: { t: number; pct: number }[];
    emotions: { t: number; emotion: Emotion }[];
    examinations: { t: number; label: string; status: string }[];
  };
  created_at?: number;
};
export type EvaluationPlan = {
  model: string; instructions: string; input: string;
  schema: { name: string; schema: Record<string, unknown>; strict: boolean };
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "omit",
    headers: init.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (!response.ok) {
    let detail: unknown;
    try { detail = ((await response.json()) as { detail?: unknown }).detail; } catch { /* no body */ }
    throw new Error(typeof detail === "string" ? detail : `Request failed (HTTP ${response.status}).`);
  }
  return response.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const api = {
  diagnostics: () => request<DiagnosticAction[]>("/api/diagnostics"),
  diagnosticPermission: (sessionId: string, body: { call_id: string; action_id: string; granted: boolean }, signal?: AbortSignal) =>
    request<DiagnosticUpdate>(`/api/voice/sessions/${sessionId}/diagnostics/permission`, { ...json("POST", body), signal }),
  patientLeft: (sessionId: string, body: { call_id: string; reason: string }, signal?: AbortSignal) =>
    request<{ patient_left: { reason: string; created_at: number } }>(`/api/voice/sessions/${sessionId}/leave`, { ...json("POST", body), signal }),
  performDiagnostic: (id: string, action_id: string, request_id: string) =>
    request<DiagnosticUpdate>(`/api/consultations/${id}/diagnostics/perform`, json("POST", { action_id, request_id })),
  personas: () => request<Persona[]>("/api/personas"),
  list: () => request<ConsultationSummary[]>("/api/consultations"),
  get: (id: string) => request<Consultation>(`/api/consultations/${id}`),
  create: (body: { persona_id: string; title: string; doctor: string }) =>
    request<Consultation>("/api/consultations", json("POST", body)),
  update: (id: string, body: { elapsed_seconds?: number; diagnosis?: string; next_steps?: string }) =>
    request<Consultation>(`/api/consultations/${id}`, json("PATCH", body)),
  finish: (id: string) => request<Consultation>(`/api/consultations/${id}/finish`, { method: "POST" }),
  submit: (id: string, body: { diagnosis: string; next_steps: string }) =>
    request<Consultation>(`/api/consultations/${id}/submit`, json("POST", body)),
  evaluationPlan: (id: string) => request<EvaluationPlan>(`/api/consultations/${id}/evaluation/plan`),
  saveEvaluation: (id: string, assessment: unknown) =>
    request<Evaluation>(`/api/consultations/${id}/evaluation`, json("POST", { assessment })),
};

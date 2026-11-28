// Typed access to the FastAPI consultation endpoints (backend/main.py).
import type { Emotion, EmotionDecisionEvent } from "./voice/protocol";
export type ConsultationStatus = "in_conversation" | "diagnosis_pending" | "evaluation";

export type Persona = { id: string; name: string; age: number; summary: string; difficulty: number };

export type TranscriptEntry = {
  key: string;
  role: "user" | "assistant";
  text: string;
  final: boolean;
  interrupted: boolean;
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
  transcript: TranscriptEntry[];
  emotion?: Emotion | null;
  emotion_events?: (EmotionDecisionEvent & { key: string })[];
  diagnosis: string;
  next_steps: string;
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
};

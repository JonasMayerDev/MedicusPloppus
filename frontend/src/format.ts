import type { ConsultationStatus } from "./api";

export const STATUS: Record<ConsultationStatus, { label: string; action: string }> = {
  in_conversation: { label: "In conversation", action: "Continue" },
  diagnosis_pending: { label: "Diagnosis pending", action: "Write diagnosis" },
  evaluation: { label: "Evaluation", action: "View" },
};

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

export function formatDate(seconds: number): string {
  return dateFormat.format(new Date(seconds * 1000));
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function difficultyLabel(level: number): "Easy" | "Medium" | "Hard" {
  return level <= 2 ? "Easy" : level === 3 ? "Medium" : "Hard";
}

const DOCTOR_KEY = "medicus_doctor_name";

// Per-browser convenience only; storage can be unavailable (private mode), so never rely on it.
export function readDoctorName(): string {
  try { return localStorage.getItem(DOCTOR_KEY) ?? ""; } catch { return ""; }
}

export function saveDoctorName(name: string): void {
  try { localStorage.setItem(DOCTOR_KEY, name.trim()); } catch { /* ignore */ }
}

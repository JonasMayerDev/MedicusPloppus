export type DiagnosticAction = { id: string; label: string; kind: "body" | "referral" };
export type DiagnosticImage = { name: string; url: string };
export type LabRow = { test: string; value: string; unit?: string; range?: string; flag?: "H" | "L" };
export type LabReport = {
  title?: string; lab?: string; patient?: string; collected?: string; reported?: string; requested_by?: string;
  sections: { name: string; rows: LabRow[] }[]; comment?: string;
};
export type DiagnosticEvent = {
  type: "diagnostic"; id: string; key: string; created_at: number;
  action_id: string; label: string; kind: "body" | "referral";
  status: "approved" | "revoked" | "denied" | "completed" | "normal" | "irrelevant";
  message: string; images: DiagnosticImage[]; report?: LabReport; granted?: boolean; steering?: string;
};
export type DiagnosticUpdate = { event: DiagnosticEvent; permissions: Record<string, boolean> };

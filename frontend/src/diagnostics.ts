export type DiagnosticAction = { id: string; label: string; kind: "body" | "referral" };
export type DiagnosticImage = { name: string; url: string };
export type DiagnosticEvent = {
  type: "diagnostic"; id: string; key: string; created_at: number;
  action_id: string; label: string; kind: "body" | "referral";
  status: "approved" | "revoked" | "denied" | "completed" | "normal" | "irrelevant";
  message: string; images: DiagnosticImage[]; granted?: boolean; steering?: string;
};
export type DiagnosticUpdate = { event: DiagnosticEvent; permissions: Record<string, boolean> };

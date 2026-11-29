import type { DiagnosticEvent } from "../diagnostics";

const STATUS_TEXT: Record<DiagnosticEvent["status"], string> = {
  approved: "Consent given", revoked: "Consent declined", denied: "Blocked, no consent",
  completed: "Findings available", normal: "No abnormal findings", irrelevant: "No abnormal findings",
};

export default function DiagnosticCard({ event, onOpen }: { event: DiagnosticEvent; onOpen: (event: DiagnosticEvent) => void }) {
  return <article className={`diagnostic-card diagnostic-${event.status}`}>
    <header>
      <span className="dx-kind">{event.kind === "body" ? "Examination" : "Referral"}</span>
      <strong>{event.label}</strong>
      <span className="dx-status">{STATUS_TEXT[event.status] ?? event.status}</span>
    </header>
    {event.status === "denied" && <p>{event.message}</p>}
    {event.report && <button type="button" className="finding-preview" onClick={() => onOpen(event)}>
      <span>Open lab report</span>
    </button>}
    {event.images.length > 0 && <button type="button" className="finding-preview" onClick={() => onOpen(event)}>
      <img src={event.images[0].url} alt={`${event.label}, first view`} loading="lazy" />
      <span>Open findings, {event.images.length} {event.images.length === 1 ? "image" : "images"}</span>
    </button>}
  </article>;
}

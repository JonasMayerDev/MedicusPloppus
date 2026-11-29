import type { DiagnosticEvent } from "../diagnostics";

export default function DiagnosticCard({ event, onOpen }: { event: DiagnosticEvent; onOpen: (event: DiagnosticEvent) => void }) {
  return <article className={`diagnostic-card diagnostic-${event.status}`}>
    <strong>{event.label}</strong>
    <p>{event.status === "normal" || event.status === "irrelevant" ? "Keine Auffälligkeiten" : event.message}</p>
    {event.images.length > 0 && <button type="button" className="finding-preview" onClick={() => onOpen(event)}>
      <img src={event.images[0].url} alt={`${event.label} — first view`} loading="lazy" />
      <span>Open findings · {event.images.length} {event.images.length === 1 ? "image" : "images"}</span>
    </button>}
  </article>;
}

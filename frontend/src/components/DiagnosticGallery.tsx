import { useEffect, useRef, useState } from "react";
import type { DiagnosticEvent } from "../diagnostics";
import LabReport from "./LabReport";

export default function DiagnosticGallery({ event, onClose, standalone = false }: {
  event: DiagnosticEvent; onClose: () => void; standalone?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const close = useRef<HTMLButtonElement | null>(null);
  const count = event.images.length;
  const image = event.images[index];
  const step = (delta: number) => { if (count) setIndex((value) => (value + delta + count) % count); };
  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
      if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [onClose, count]);
  const report = event.report;
  // Lab reports need room to read: they always open over the whole screen.
  return <div className={`diagnostic-overlay ${standalone || report ? "standalone" : ""}`}
    onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className={`diagnostic-gallery ${image || report ? "" : "compact"} ${report ? "report" : ""}`} role="dialog" aria-label={`${event.label} findings`}>
      <header>
        <h2>{event.label}</h2>
        <button type="button" className="gallery-close" ref={close} onClick={onClose} aria-label="Close findings">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
        </button>
      </header>
      {report ? <div className="lab-scroll"><LabReport report={report} /></div> : image ? <>
        <div className="gallery-image">
          {broken[image.url] ? <p role="alert">This image is no longer available.</p>
            : <img src={image.url} alt={`${event.label}, view ${index + 1}: ${image.name}`}
              onError={() => setBroken((previous) => ({ ...previous, [image.url]: true }))} />}
        </div>
        {count > 1 && <nav aria-label="Finding views">
          <button type="button" className="button ghost small" onClick={() => step(-1)}>← Previous</button>
          <span className="mono" aria-live="polite">{index + 1} / {count}</span>
          <button type="button" className="button ghost small" onClick={() => step(1)}>Next →</button>
        </nav>}
      </> : <p className="normal-finding" role="status">
        {event.status === "normal" || event.status === "irrelevant" ? "No abnormal findings" : event.message}
      </p>}
    </section>
  </div>;
}

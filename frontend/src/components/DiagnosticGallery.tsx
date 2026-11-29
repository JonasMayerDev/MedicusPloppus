import { useEffect, useRef, useState } from "react";
import type { DiagnosticEvent } from "../diagnostics";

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
  return <div className={`diagnostic-overlay ${standalone ? "standalone" : ""}`}>
    <section className="diagnostic-gallery" role="dialog" aria-label={`${event.label} findings`}>
      <header><h2>{event.label}</h2><button type="button" className="button ghost" ref={close} onClick={onClose}>Close ×</button></header>
      {image ? <>
        <div className="gallery-image">
          {broken[image.url] ? <p role="alert">This image is no longer available.</p>
            : <img src={image.url} alt={`${event.label}, view ${index + 1}: ${image.name}`}
              onError={() => setBroken((previous) => ({ ...previous, [image.url]: true }))} />}
        </div>
        <nav aria-label="Finding views">
          <button type="button" className="button ghost" disabled={count <= 1} onClick={() => step(-1)}>← Previous</button>
          <span aria-live="polite">{index + 1} / {count}</span>
          <button type="button" className="button ghost" disabled={count <= 1} onClick={() => step(1)}>Next →</button>
        </nav>
        <p className="muted gallery-caption">{image.name}</p>
      </> : <p className="normal-finding" role="status">
        {event.status === "normal" || event.status === "irrelevant" ? "Keine Auffälligkeiten" : event.message}
      </p>}
    </section>
  </div>;
}

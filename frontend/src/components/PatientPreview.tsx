import { useId, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

const MARGIN = 20;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const DIRECTIONS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

export default function PatientPreview({ face, label, onSwitch, children }: {
  face: boolean; label: string; onSwitch: () => void; children: ReactNode;
}) {
  const element = useRef<HTMLButtonElement>(null);
  // Normalized coordinates keep the window in bounds when the stage is resized.
  const [position, setPosition] = useState({ x: 0, y: 1 });
  const [bounds, setBounds] = useState<{ x: number; y: number }>();
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const hint = useId();

  useLayoutEffect(() => {
    const button = element.current;
    const stage = button?.parentElement;
    if (!button || !stage) return;
    const measure = () => setBounds({
      x: Math.max(0, stage.clientWidth - button.offsetWidth - MARGIN * 2),
      y: Math.max(0, stage.clientHeight - button.offsetHeight - MARGIN * 2),
    });
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    observer.observe(button);
    measure();
    return () => observer.disconnect();
  }, []);

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY,
      left: event.currentTarget.offsetLeft, top: event.currentTarget.offsetTop, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId || !bounds) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) < 6) return;
    current.moved = true;
    setDragging(true);
    setPosition({ x: bounds.x ? clamp((current.left + dx - MARGIN) / bounds.x) : 0,
      y: bounds.y ? clamp((current.top + dy - MARGIN) / bounds.y) : 0 });
  }

  function finish(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    if (drag.current?.id !== event.pointerId) return;
    suppressClick.current = cancelled || drag.current.moved;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  return <button ref={element} type="button"
    className={`stage-mini${face ? " stage-mini-face" : ""}${dragging ? " is-dragging" : ""}`}
    style={bounds ? { left: MARGIN + position.x * bounds.x, top: MARGIN + position.y * bounds.y, bottom: "auto" } : undefined}
    aria-label={label} aria-describedby={hint} title="Drag to move · click to switch view"
    onPointerDown={start} onPointerMove={move} onPointerUp={event => finish(event)}
    onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)}
    onClick={event => {
      // A drag must not trigger the button's original view-switch action.
      if (event.detail !== 0 && suppressClick.current) { suppressClick.current = false; return; }
      onSwitch();
    }}
    onKeyDown={event => {
      const direction = DIRECTIONS[event.key];
      if (event.key === "Home") { event.preventDefault(); setPosition({ x: 0, y: 1 }); }
      if (!direction || !bounds) return;
      event.preventDefault();
      const step = event.shiftKey ? 50 : 20;
      setPosition(previous => ({
        x: bounds.x ? clamp(previous.x + direction[0] * step / bounds.x) : 0,
        y: bounds.y ? clamp(previous.y + direction[1] * step / bounds.y) : 0,
      }));
    }}>
    {children}
    <span className="stage-mini-label">{face ? "Face" : "Body"}</span>
    <span id={hint} className="stage-mini-hint">Drag or use arrow keys to move. Home resets the position. Click or press Enter to switch views.</span>
  </button>;
}

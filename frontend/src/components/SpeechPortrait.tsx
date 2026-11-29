import { useEffect, useRef, useState, type RefObject } from "react";
import { FaceMorphRenderer, loadMesh, loadPortrait, type MorphFrame } from "../animation/faceMorph.js";

export type SpeechAssets = { closed: string; closedMesh: string; open: string; openMesh: string };
export type SpeechRenderStatus = "loading" | "ready" | "error";

export default function SpeechPortrait({ assets, opening, active, manual, onStatus }: {
  assets: SpeechAssets; opening: RefObject<number>; active: boolean; manual: number;
  onStatus: (status: SpeechRenderStatus) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef<{ renderer: FaceMorphRenderer; closed: MorphFrame; open: MorphFrame } | null>(null);
  const [ready, setReady] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [contextVersion, setContextVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let instance: FaceMorphRenderer | null = null;
    const element = canvas.current;
    setReady(false);
    onStatus("loading");
    const lost = (event: Event) => {
      event.preventDefault();
      setReady(false);
      onStatus("error");
      state.current?.renderer.dispose();
      state.current = null;
    };
    const restored = () => setContextVersion(value => value + 1);
    element?.addEventListener("webglcontextlost", lost);
    element?.addEventListener("webglcontextrestored", restored);
    void Promise.all([loadPortrait(assets.closed), loadMesh(assets.closedMesh),
      loadPortrait(assets.open), loadMesh(assets.openMesh)]).then(([closedImage, closedMesh, openImage, openMesh]) => {
      if (cancelled || !element) return;
      const region = openMesh.speechScope === "face" && openMesh.mask
        ? { mask: openMesh.mask } : openMesh.speechRegion ? { region: openMesh.speechRegion } : null;
      if (!region) throw new Error("Missing speech region");
      instance = new FaceMorphRenderer(element, closedImage, closedMesh, region);
      const closed = instance.prepare(`${assets.closed}|${assets.closedMesh}`, closedImage, closedMesh);
      const open = instance.prepare(`${assets.open}|${assets.openMesh}`, openImage, openMesh);
      instance.renderBlend(closed, open, 0);
      state.current = { renderer: instance, closed, open };
      setReady(true);
      setGeneration(value => value + 1);
      onStatus("ready");
    }).catch(() => {
      instance?.dispose();
      if (!cancelled) { setReady(false); onStatus("error"); }
    });
    return () => {
      cancelled = true;
      element?.removeEventListener("webglcontextlost", lost);
      element?.removeEventListener("webglcontextrestored", restored);
      instance?.dispose();
      state.current = null;
    };
  }, [assets.closed, assets.closedMesh, assets.open, assets.openMesh, contextVersion, onStatus]);

  useEffect(() => {
    let frame = 0;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = () => {
      const current = state.current;
      if (!current) return;
      try {
        current.renderer.renderBlend(current.closed, current.open, active ? reduced ? 0 : opening.current : manual);
      } catch {
        setReady(false);
        onStatus("error");
        return;
      }
      if (active && !reduced) frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [active, manual, opening, generation, onStatus]);

  return <svg className="figure face-figure" viewBox="60 92 216 172" role="img" aria-label="Mia: nervöser Ausdruck mit animiertem Gesicht beim Sprechen">
    <image href={assets.closed} width="320" height="360" preserveAspectRatio="xMidYMax meet" visibility={ready ? "hidden" : undefined} />
    <foreignObject width="320" height="360" aria-hidden="true" style={{ visibility: ready ? "visible" : "hidden" }}>
      <canvas ref={canvas} style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", objectPosition: "center bottom" }} />
    </foreignObject>
  </svg>;
}

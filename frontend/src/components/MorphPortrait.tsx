import { useEffect, useRef, useState } from "react";
import { FaceMorphRenderer, loadMesh, loadPortrait } from "../animation/faceMorph.js";

type Props = { baseUrl: string; baseMeshUrl: string; imageUrl: string; meshUrl: string; duration?: number;
  onReady: (ready: boolean) => void };

/** SVG keeps its normal portrait underneath until a complete morph frame is ready. */
export function MorphPortrait({ baseUrl, baseMeshUrl, imageUrl, meshUrl, duration = 700, onReady }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<FaceMorphRenderer | null>(null);
  const [ready, setReady] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [contextVersion, setContextVersion] = useState(0);

  useEffect(() => {
    onReady(ready);
    return () => onReady(false);
  }, [ready, onReady]);

  useEffect(() => {
    let cancelled = false;
    let instance: FaceMorphRenderer | null = null;
    setReady(false);
    const element = canvas.current;
    const lost = (event: Event) => {
      event.preventDefault();
      setReady(false);
      renderer.current?.dispose();
      renderer.current = null;
    };
    const restored = () => setContextVersion(value => value + 1);
    element?.addEventListener("webglcontextlost", lost);
    element?.addEventListener("webglcontextrestored", restored);
    void Promise.all([loadPortrait(baseUrl), loadMesh(baseMeshUrl)]).then(([base, mesh]) => {
      if (cancelled || !element) return;
      instance = new FaceMorphRenderer(element, base, mesh);
      renderer.current = instance;
      // Wake the target effect once the renderer has its shared topology.
      setGeneration(value => value + 1);
    }).catch(() => { if (!cancelled) setReady(false); });
    return () => {
      cancelled = true;
      element?.removeEventListener("webglcontextlost", lost);
      element?.removeEventListener("webglcontextrestored", restored);
      instance?.dispose();
      renderer.current = null;
    };
  }, [baseUrl, baseMeshUrl, contextVersion]);

  useEffect(() => {
    const instance = renderer.current;
    if (!instance) return;
    let cancelled = false;
    void Promise.all([loadPortrait(imageUrl), loadMesh(meshUrl)]).then(([image, mesh]) => {
      if (cancelled || renderer.current !== instance) return;
      const frame = instance.prepare(`${imageUrl}|${meshUrl}`, image, mesh);
      instance.transition(frame, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration);
      setReady(true);
    }).catch(() => { if (!cancelled) setReady(false); });
    return () => { cancelled = true; };
  }, [imageUrl, meshUrl, generation, duration]);

  return <foreignObject x="0" y="0" width="320" height="360" pointerEvents="none" aria-hidden="true"
    style={{ visibility: ready ? "visible" : "hidden" }}>
    <canvas ref={canvas} style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", objectPosition: "center bottom" }} />
  </foreignObject>;
}

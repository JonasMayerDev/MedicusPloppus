import { useEffect, useRef, useState, type RefObject } from "react";
import { FaceMorphRenderer, loadMesh, loadPortrait } from "../animation/faceMorph.js";
import { EmotionSpeechController } from "../animation/emotionSpeech.js";

type Props = {
  baseUrl: string; baseMeshUrl: string; restUrl: string; restMeshUrl: string;
  openUrl?: string; openMeshUrl?: string; opening: RefObject<number>;
  audioActive: boolean; duration: number; onReady: (ready: boolean) => void;
};

export default function AnimatedPatientPortrait(props: Props) {
  const { baseUrl, baseMeshUrl, restUrl, restMeshUrl, openUrl, openMeshUrl, opening, audioActive, duration, onReady } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef<{ renderer: FaceMorphRenderer; controller: EmotionSpeechController } | null>(null);
  const latestOpening = useRef(opening);
  latestOpening.current = opening;
  const [generation, setGeneration] = useState(0);
  const [contextVersion, setContextVersion] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => { onReady(ready); return () => onReady(false); }, [ready, onReady]);
  useEffect(() => {
    let cancelled = false;
    let renderer: FaceMorphRenderer | null = null;
    let controller: EmotionSpeechController | null = null;
    const element = canvas.current;
    setReady(false);
    const lost = (event: Event) => {
      event.preventDefault(); setReady(false);
      state.current?.controller.dispose(); state.current?.renderer.dispose(); state.current = null;
    };
    const restored = () => setContextVersion(value => value + 1);
    element?.addEventListener("webglcontextlost", lost);
    element?.addEventListener("webglcontextrestored", restored);
    void Promise.all([loadPortrait(baseUrl), loadMesh(baseMeshUrl)]).then(([base, mesh]) => {
      if (cancelled || !element) return;
      renderer = new FaceMorphRenderer(element, base, mesh, { mask: mesh.mask });
      controller = new EmotionSpeechController(renderer, () => latestOpening.current.current,
        () => { if (!cancelled) setReady(false); });
      state.current = { renderer, controller };
      setGeneration(value => value + 1);
    }).catch(() => { renderer?.dispose(); if (!cancelled) setReady(false); });
    return () => {
      cancelled = true;
      element?.removeEventListener("webglcontextlost", lost);
      element?.removeEventListener("webglcontextrestored", restored);
      controller?.dispose(); renderer?.dispose(); state.current = null;
    };
  }, [baseUrl, baseMeshUrl, contextVersion]);

  useEffect(() => {
    const active = state.current;
    if (!active) return;
    // Typed copy: narrowing does not carry into the hoisted function below.
    const current: NonNullable<typeof active> = active;
    let cancelled = false;
    async function target() {
      const [restImage, restMesh] = await Promise.all([loadPortrait(restUrl), loadMesh(restMeshUrl)]);
      const speech = openUrl && openMeshUrl
        ? await Promise.all([loadPortrait(openUrl), loadMesh(openMeshUrl)]).catch(() => null) : null;
      if (cancelled || state.current !== current) return;
      const rest = current.renderer.prepare(`${restUrl}|${restMeshUrl}`, restImage, restMesh);
      const open = speech ? current.renderer.prepare(`${openUrl}|${openMeshUrl}`, speech[0], speech[1]) : rest;
      current.controller.setTarget({ rest, open }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration);
      if (current.controller.disposed) throw new Error("Portrait rendering failed");
      setReady(true);
    }
    void target().catch(() => { if (!cancelled) setReady(false); });
    return () => { cancelled = true; };
  }, [restUrl, restMeshUrl, openUrl, openMeshUrl, duration, generation]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => state.current?.controller.setActive(audioActive && !media.matches);
    update(); media.addEventListener("change", update);
    return () => { media.removeEventListener("change", update); state.current?.controller.setActive(false); };
  }, [audioActive, generation]);

  return <foreignObject width="320" height="360" aria-hidden="true" pointerEvents="none"
    style={{ visibility: ready ? "visible" : "hidden" }}>
    <canvas ref={canvas} style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", objectPosition: "center bottom" }} />
  </foreignObject>;
}

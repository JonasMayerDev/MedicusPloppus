// Transparent patient images with SVG fallbacks and the same examination targets.
import { useState } from "react";
import type { PatientAppearance } from "../api";
import type { Emotion } from "../voice/protocol";

function useAppearanceImage(candidates: (string | null | undefined)[]) {
  const [failed, setFailed] = useState<string[]>([]);
  const url = candidates.find((candidate): candidate is string => !!candidate && !failed.includes(candidate));
  return { url, onError: () => { if (url) setFailed((previous) => [...previous, url]); } };
}

type Point = [number, number];

/** Closed Catmull-Rom spline through the points, as an SVG path. */
function smoothPath(points: Point[]): string {
  const n = points.length;
  const at = (i: number) => points[(i + n) % n];
  let d = `M${at(0)[0]},${at(0)[1]}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0]},${p2[1]}`;
  }
  return `${d}Z`;
}

// Right half of the body outline (viewer's right), from the neck down to the crotch.
const HALF: Point[] = [
  [109, 56], [111, 76], [128, 84], [142, 90], [149, 104],
  [152, 130], [155, 168], [159, 204], [162, 230],
  [166, 246], [166, 262], [160, 270], [154, 264], [152, 248],
  [151, 230], [147, 204], [142, 168], [138, 134], [135, 122],
  [133, 146], [128, 190], [130, 222], [135, 246],
  [133, 290], [129, 334], [127, 374], [125, 410],
  [129, 424], [132, 432], [118, 434], [108, 431],
  [107, 412], [108, 374], [108, 334], [105, 292], [100, 262],
];
const OUTLINE = smoothPath([
  ...HALF,
  ...HALF.slice(0, -1).reverse().map(([x, y]): Point => [200 - x, y]),
]);

const BODY_TARGETS: { id: string; x: number; y: number; rx: number; ry: number }[] = [
  { id: "head", x: 100, y: 35, rx: 23, ry: 26 },
  { id: "chest", x: 100, y: 116, rx: 32, ry: 34 },
  { id: "abdomen", x: 100, y: 191, rx: 28, ry: 40 },
  { id: "right_arm", x: 55, y: 166, rx: 13, ry: 55 },
  { id: "left_arm", x: 145, y: 166, rx: 13, ry: 55 },
  { id: "right_hand", x: 40, y: 250, rx: 15, ry: 23 },
  { id: "left_hand", x: 160, y: 250, rx: 15, ry: 23 },
  { id: "right_leg", x: 78, y: 342, rx: 18, ry: 85 },
  { id: "left_leg", x: 122, y: 342, rx: 18, ry: 85 },
];

export function BodyFigure({ onExamine, permissions = {}, disabled = false, appearance }: {
  onExamine?: (actionId: string) => void; permissions?: Record<string, boolean>; disabled?: boolean; appearance?: PatientAppearance;
}) {
  const image = useAppearanceImage([appearance?.body]);
  return (
    <svg className="figure body-figure" viewBox="0 0 200 450" role={onExamine ? "group" : "img"} aria-label="Full-body view of the patient">
      {image.url ? <image key={image.url} href={image.url} x="0" y="0" width="200" height="450" preserveAspectRatio="xMidYMid meet" onError={image.onError} /> : <>
      <line className="midline" x1="100" y1="8" x2="100" y2="440" />
      <path className="skin" d={OUTLINE} />
      <ellipse className="skin" cx="100" cy="36" rx="20" ry="24" />
      {/* Clinical convention: the patient's right side is on the viewer's left. */}
      <text className="side" x="26" y="30">R</text>
      <text className="side" x="166" y="30">L</text>
      </>}
      {onExamine && BODY_TARGETS.map((target) => <ellipse key={target.id}
        className={`body-target ${permissions[target.id] ? "permitted" : "locked"}`}
        cx={target.x} cy={target.y} rx={target.rx} ry={target.ry}
        role="button" tabIndex={disabled ? -1 : 0} aria-disabled={disabled}
        aria-label={`Examine ${target.id.replaceAll("_", " ")}${permissions[target.id] ? ": permission granted" : ": permission not granted"}`}
        onClick={() => { if (!disabled) onExamine(target.id); }}
        onKeyDown={(e) => { if (!disabled && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onExamine(target.id); } }}>
        <title>{target.id.replaceAll("_", " ")} · {permissions[target.id] ? "permission granted" : "ask permission first"}</title>
      </ellipse>)}
    </svg>
  );
}

export function FaceFigure({ talking = false, emotion = null, appearance }: {
  talking?: boolean; emotion?: Emotion | null; appearance?: PatientAppearance;
}) {
  const emotionalImage = emotion ? appearance?.emotions[emotion] : undefined;
  const image = useAppearanceImage([emotionalImage, appearance?.face]);
  const description = image.url && image.url === emotionalImage ? `Portrait of the patient: ${emotion}` : "Standard portrait of the patient";
  return (
    <svg className="figure face-figure" viewBox="0 0 320 360" role="img" aria-label={description}>
      {image.url ? <image key={image.url} href={image.url} x="0" y="0" width="320" height="360" preserveAspectRatio="xMidYMid meet" onError={image.onError} /> : <>
      <path className="skin" d="M36 360 C46 306 96 284 132 276 L188 276 C224 284 274 306 284 360 Z" />
      <path className="skin" d="M134 222 L131 276 C146 292 174 292 189 276 L186 222 Z" />
      <path className="skin" d="M106 128 C95 122 90 140 97 154 C100 160 106 161 109 158" />
      <path className="skin" d="M214 128 C225 122 230 140 223 154 C220 160 214 161 211 158" />
      <path className="skin" d="M106 138 C106 84 134 60 160 60 C186 60 214 84 214 138 C214 184 194 226 160 234 C126 226 106 184 106 138 Z" />
      <path className="hair" d="M104 134 C98 82 128 50 162 52 C198 54 224 84 216 134 C212 110 200 96 182 90 C164 100 134 106 114 108 C109 116 106 125 104 134 Z" />
      <path className="line thin" d="M126 132 Q137 126 149 130 M171 130 Q183 126 194 132" />
      <ellipse className="eye" cx="138" cy="145" rx="4.2" ry="3.4" />
      <ellipse className="eye" cx="182" cy="145" rx="4.2" ry="3.4" />
      <path className="line thin" d="M160 150 L156 176 Q160 181 167 177" />
      {talking && emotion !== "dead"
        ? <ellipse className="mouth talking" cx="160" cy="199" rx="11" ry="5" />
        : <path className="line" d="M146 198 Q160 204 174 198" />}
      </>}
    </svg>
  );
}

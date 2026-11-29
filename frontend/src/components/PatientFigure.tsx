// Transparent patient images with SVG fallbacks and the same examination targets.
import { useId, useState, type RefObject } from "react";
import type { PatientAppearance } from "../api";
import type { Emotion } from "../voice/protocol";
import { MorphPortrait } from "./MorphPortrait";
import AnimatedPatientPortrait from "./AnimatedPatientPortrait";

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

// Alignment for the supplied 3258×4344 portrait, including its transparent margins.
// The image and targets share the same SVG coordinate frame at every screen size.
const PHOTO_TARGETS = [
  { id: "head", path: "M65 43a35 46 0 1 0 70 0a35 46 0 1 0-70 0" },
  { id: "chest", path: "M64 126a36 28 0 1 0 72 0a36 28 0 1 0-72 0" },
  { id: "abdomen", path: "M60 193a40 35 0 1 0 80 0a40 35 0 1 0-80 0" },
  { id: "right_arm", path: "M50 93L34 112L28 150L21 185L22 222L35 231L45 192L54 159L59 119Z" },
  { id: "left_arm", path: "M150 93L166 112L172 150L179 185L178 222L165 231L155 192L146 159L141 119Z" },
  { id: "right_hand", path: "M14 259a13 24 0 1 0 26 0a13 24 0 1 0-26 0" },
  { id: "left_hand", path: "M159 259a12 24 0 1 0 24 0a12 24 0 1 0-24 0" },
  { id: "right_leg", path: "M43 233L97 244L90 314L85 379L86 434L86 458L50 458L54 433L52 379L53 314L42 260Z" },
  { id: "left_leg", path: "M98 244L154 233L154 260L144 314L144 379L135 433L144 458L109 458L112 433L110 379L106 314Z" },
];

// Mia's fullbody.png: coordinates in the original 1086×1448 image.
const MIA_TARGETS = [
  { id: "head", path: "M419 165a133 135 0 1 0 266 0a133 135 0 1 0-266 0" },
  { id: "chest", path: "M446 319L656 319L674 477L425 477Z" },
  { id: "abdomen", path: "M425 480L674 480L674 553L692 654L655 671L456 671L398 687L421 608Z" },
  { id: "right_arm", path: "M424 319L366 365L347 472L338 578L335 624L328 697L328 746L369 751L391 680L408 613L435 532L451 397Z" },
  { id: "left_arm", path: "M664 319L717 352L742 458L755 570L751 620L755 697L752 746L714 746L698 681L684 618L665 543L656 404Z" },
  { id: "right_leg", path: "M399 690L547 690L545 823L532 965L519 1118L505 1345L505 1411L489 1438L406 1438L406 1411L424 1347L405 1157L410 1027L410 941L398 816Z" },
  { id: "left_leg", path: "M551 690L692 682L702 804L683 943L678 1086L676 1203L660 1345L681 1407L682 1438L585 1438L583 1409L590 1345L574 1190L565 1050L557 939L550 834Z" },
  { id: "right_hand", path: "M329 741L369 748L381 789L386 820L380 844L370 833L371 857L376 870L369 883L350 869L333 846L322 811Z" },
  { id: "left_hand", path: "M714 742L752 743L760 793L757 830L741 859L719 879L708 875L711 861L719 842L706 849L695 844L700 809L704 776Z" },
];

const DRAWING_TARGETS = BODY_TARGETS.map((target) => ({ id: target.id,
  path: `M${target.x - target.rx} ${target.y}a${target.rx} ${target.ry} 0 1 0 ${2 * target.rx} 0a${target.rx} ${target.ry} 0 1 0 ${-2 * target.rx} 0`,
}));

// Portrait photos are 1312×1199; the SVG uses that frame so the whole portrait always fits.
const FACE_W = 1312;
const FACE_H = 1199;
// Inner-face region of the portrait (in portrait pixels) that changes between expressions.
const EXPRESSION_REGION = "M510 210C560 165 780 160 853 215C892 260 912 345 904 430C913 520 875 652 810 704C748 755 617 755 550 700C477 641 447 529 451 440C450 344 470 258 510 210Z";
// Mia's portrait mapped onto the head of fullbody.png (portrait px -> full-body px), registered
// from matched facial features (scale 0.2954, 0.57° rotation). Regenerate if either image changes.
const MIA_PORTRAIT_ON_BODY = "matrix(0.295399 0.0029207 -0.0029207 0.295399 353.449 30.0605)";
// fullbody.png (1086×1448) as drawn in the 200×450 body frame.
const MIA_BODY_FRAME = "translate(-75,-8.333333) scale(0.3222836096)";

function ExpressionMask({ id }: { id: string }) {
  return (
    <defs>
      <filter id={`${id}-soft`}><feGaussianBlur stdDeviation="28" /></filter>
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width={FACE_W} height={FACE_H}>
        <path fill="white" filter={`url(#${id}-soft)`} d={EXPRESSION_REGION} />
      </mask>
    </defs>
  );
}

/** The masked inner face; the previous expression stays visible until the next one has loaded. */
function ExpressionLayers({ url, maskId, onError }: { url: string; maskId: string; onError: () => void }) {
  const [shown, setShown] = useState<string>();
  const photo = { width: FACE_W, height: FACE_H, preserveAspectRatio: "xMidYMax meet", mask: `url(#${maskId})` };
  return <>
    {shown && shown !== url && <image href={shown} {...photo} />}
    <image key={url} href={url} {...photo} opacity={shown === url ? 1 : 0} onLoad={() => setShown(url)} onError={onError} />
  </>;
}

export function BodyFigure({ onExamine, permissions = {}, disabled = false, appearance, personaId, emotion = null }: {
  onExamine?: (actionId: string) => void; permissions?: Record<string, boolean>; disabled?: boolean; appearance?: PatientAppearance; personaId?: string;
  emotion?: Emotion | null;
}) {
  const image = useAppearanceImage([appearance?.body]);
  const miaImage = !!image.url && personaId === "mia-wagner";
  // The portrait's face (with the live expression) replaces the static face of the full-body image.
  const face = useAppearanceImage([emotion ? appearance?.emotions[emotion] : undefined, appearance?.face]);
  const maskId = `body-expression-${useId().replaceAll(":", "")}`;
  const targets = image.url ? miaImage ? MIA_TARGETS : PHOTO_TARGETS : DRAWING_TARGETS;
  return (
    <svg className="figure body-figure" viewBox="0 0 200 450" preserveAspectRatio="xMidYMax meet" role={onExamine ? "group" : "img"} aria-label="Full-body view of the patient">
      <g transform={image.url ? "translate(0,-8.333333)" : undefined}>
      <g className="patient-art">
      {image.url ? <>
        <image key={image.url} href={image.url} x="-75" y="-8.333333" width="350" height="466.666667" preserveAspectRatio="xMidYMid meet" onError={image.onError} />
        {miaImage && face.url && <g className="body-face" transform={`${MIA_BODY_FRAME} ${MIA_PORTRAIT_ON_BODY}`}>
          <ExpressionMask id={maskId} />
          <ExpressionLayers url={face.url} maskId={maskId} onError={face.onError} />
        </g>}
      </> : <>
      <line className="midline" x1="100" y1="8" x2="100" y2="440" />
      <path className="skin" d={OUTLINE} />
      <ellipse className="skin" cx="100" cy="36" rx="20" ry="24" />
      {/* Clinical convention: the patient's right side is on the viewer's left. */}
      <text className="side" x="26" y="30">R</text>
      <text className="side" x="166" y="30">L</text>
      </>}
      </g>
      <g transform={miaImage ? "translate(-75,-8.333333) scale(0.3222836096)" : undefined}>
      {onExamine && targets.map((target) => <path key={target.id}
        className={`body-target ${permissions[target.id] ? "permitted" : "locked"}`}
        d={target.path}
        role="button" tabIndex={disabled ? -1 : 0} aria-disabled={disabled}
        aria-label={`Examine ${target.id.replaceAll("_", " ")}${permissions[target.id] ? ": permission granted" : ": permission not granted"}`}
        onClick={() => { if (!disabled) onExamine(target.id); }}
        onKeyDown={(e) => { if (!disabled && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onExamine(target.id); } }}>
        <title>{target.id.replaceAll("_", " ")} · {permissions[target.id] ? "permission granted" : "ask permission first"}</title>
      </path>)}
      </g>
      </g>
    </svg>
  );
}

<<<<<<< HEAD
// The 320×360 drawing, scaled to the portrait frame and centred.
const DRAWING_SCALE = FACE_H / 360;
const DRAWING_TRANSFORM = `translate(${((FACE_W - 320 * DRAWING_SCALE) / 2).toFixed(1)},0) scale(${DRAWING_SCALE.toFixed(4)})`;

export function FaceFigure({ talking = false, emotion = null, appearance, personaId }: {
  talking?: boolean; emotion?: Emotion | null; appearance?: PatientAppearance; personaId?: string;
=======
export function FaceFigure({ talking = false, emotion = null, appearance, personaId, morphDuration = 700, closeUp = false,
  speechOpening, speechActive = false }: {
  talking?: boolean; emotion?: Emotion | null; appearance?: PatientAppearance; personaId?: string; morphDuration?: number; closeUp?: boolean;
  speechOpening?: RefObject<number>; speechActive?: boolean;
>>>>>>> 3ac20d1a4d3c32784ccec077ba8b18bc4f4fae1f
}) {
  const emotionalImage = emotion ? appearance?.emotions[emotion] : undefined;
  const image = useAppearanceImage([emotionalImage, appearance?.face]);
  const original = useAppearanceImage([appearance?.face]);
<<<<<<< HEAD
=======
  const [shownExpression, setShownExpression] = useState<string>();
  const [morphReady, setMorphReady] = useState(false);
>>>>>>> 3ac20d1a4d3c32784ccec077ba8b18bc4f4fae1f
  const maskId = `expression-${useId().replaceAll(":", "")}`;
  const blendExpression = personaId === "mia-wagner" && image.url === emotionalImage && !!image.url && !!original.url;
  const morphUrl = image.url === original.url ? appearance?.morphs?.face : emotion ? appearance?.morphs?.[emotion] : undefined;
  const canMorph = !!(image.url && original.url && appearance?.morphs?.face && morphUrl);
  const speechKey = emotion && image.url === emotionalImage ? emotion : "face";
  const speech = emotion === "dead" ? undefined : appearance?.speech?.[speechKey];
  const description = image.url && image.url === emotionalImage ? `Portrait of the patient: ${emotion}` : "Standard portrait of the patient";
  const photo = { width: FACE_W, height: FACE_H, preserveAspectRatio: "xMidYMax meet" };
  return (
<<<<<<< HEAD
    <svg className="figure face-figure" viewBox={`0 0 ${FACE_W} ${FACE_H}`} preserveAspectRatio="xMidYMax meet" role="img" aria-label={description}>
      {blendExpression && <ExpressionMask id={maskId} />}
      <g className="patient-art">
=======
    <svg className="figure face-figure" viewBox={closeUp && image.url ? "60 92 216 172" : "0 0 320 360"}
      preserveAspectRatio={closeUp ? "xMidYMid meet" : "xMidYMax meet"} role="img" aria-label={description}>
      {blendExpression && <defs>
        <filter id={`${maskId}-soft`}><feGaussianBlur stdDeviation="7" /></filter>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="320" height="360">
          <svg width="320" height="360" viewBox="0 0 1312 1199" preserveAspectRatio="xMidYMax meet">
            <path fill="white" filter={`url(#${maskId}-soft)`}
              d="M510 210C560 165 780 160 853 215C892 260 912 345 904 430C913 520 875 652 810 704C748 755 617 755 550 700C477 641 447 529 451 440C450 344 470 258 510 210Z" />
          </svg>
        </mask>
      </defs>}
      <g className="patient-art" visibility={canMorph && morphReady ? "hidden" : undefined}>
>>>>>>> 3ac20d1a4d3c32784ccec077ba8b18bc4f4fae1f
      {blendExpression ? <>
        <image href={original.url} {...photo} onError={original.onError} />
        <ExpressionLayers url={image.url!} maskId={maskId} onError={image.onError} />
      </> : image.url ? <image key={image.url} href={image.url} {...photo} onError={image.onError} /> : <g transform={DRAWING_TRANSFORM}>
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
      </g>}
      </g>
      {image.url && original.url && appearance?.morphs?.face && morphUrl && (speechOpening
        ? <AnimatedPatientPortrait baseUrl={original.url} baseMeshUrl={appearance.morphs.face}
          restUrl={image.url} restMeshUrl={morphUrl} openUrl={speech?.image} openMeshUrl={speech?.morph}
          opening={speechOpening} audioActive={speechActive && emotion !== "dead"} duration={morphDuration} onReady={setMorphReady} />
        : <MorphPortrait baseUrl={original.url} baseMeshUrl={appearance.morphs.face} imageUrl={image.url} meshUrl={morphUrl}
          duration={morphDuration} onReady={setMorphReady} />)}
    </svg>
  );
}

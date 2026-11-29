import { EMOTION_LABELS } from "../voice/emotion";
import type { Emotion } from "../voice/protocol";

const DESCRIPTIONS: Record<Emotion, string> = {
  neutral: "Calm and attentive",
  happy: "At ease and comfortable with you",
  sad: "Feeling low or emotionally hurt",
  angry: "Irritated or feels dismissed",
  fearful: "Worried about a concrete threat",
  skeptical: "Not yet convinced by you",
  hopeful: "Optimistic that you can help",
  pain: "In physical discomfort right now",
  nervous: "Uneasy and a little tense",
  surprised: "Caught off guard by something new",
  disappointed: "Expected more from this visit",
  dead: "The patient has died",
};

// Mouth and brow strokes drawn inside a 24×24 face circle.
const FEATURES: Record<Emotion | "unset", string> = {
  neutral: "M9 15.5h6",
  happy: "M8 14.5c1 1.6 2.4 2.4 4 2.4s3-.8 4-2.4",
  hopeful: "M8.5 15c1 1 2.2 1.5 3.5 1.5s2.5-.5 3.5-1.5M7.5 7.5l2 .5M16.5 7.5l-2 .5",
  sad: "M8.5 17c1-1.3 2.2-2 3.5-2s2.5.7 3.5 2M7.5 8.5l2-1M16.5 8.5l-2-1",
  disappointed: "M9 16.5h6M7.5 8l2 .5M16.5 8l-2 .5",
  angry: "M8.5 16.5c1-1 2.2-1.5 3.5-1.5s2.5.5 3.5 1.5M7.5 7l2.5 1.5M16.5 7L14 8.5",
  fearful: "M10 15.5h4v1.5h-4zM7.5 7.5l2-1M16.5 7.5l-2-1",
  nervous: "M8.5 16l1.2-1 1.2 1 1.1-1 1.2 1 1.2-1 1.1 1",
  skeptical: "M9 16l6-1M7.5 8h2.5M14 7l2.5 1",
  surprised: "M12 14.5a1.6 1.6 0 1 1 0 3.2a1.6 1.6 0 1 1 0-3.2M7.5 7l2-.8M16.5 7l-2-.8",
  pain: "M8.5 16.5c1-1 2.2-1.5 3.5-1.5s2.5.5 3.5 1.5M8 9l2 1-2 1M16 9l-2 1 2 1",
  dead: "M9 16h6M7.8 8.8l2.4 2.4M10.2 8.8l-2.4 2.4M13.8 8.8l2.4 2.4M16.2 8.8l-2.4 2.4",
  unset: "M9 15.5h6",
};
// Eyes for every face except the ones whose features already draw them.
const EYES = "M9 10.5v.01M15 10.5v.01";

export function MoodIcon({ emotion }: { emotion: Emotion | null }) {
  const key = emotion ?? "unset";
  return (
    <svg className="mood-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      {key !== "pain" && key !== "dead" && <path className="mood-eyes" d={EYES} />}
      <path d={FEATURES[key]} />
    </svg>
  );
}

/** The patient's current mood, shown on the stage next to the portrait. */
export default function MoodBadge({ emotion }: { emotion: Emotion | null }) {
  return (
    <div className={`mood-badge emotion-${emotion ?? "unset"}`} role="status" aria-live="polite" aria-label="Patient mood">
      <MoodIcon emotion={emotion} />
      <span className="mood-text">
        <strong>{emotion ? EMOTION_LABELS[emotion] : "Assessing"}</strong>
        <span className="mood-desc">{emotion ? DESCRIPTIONS[emotion] : "Reading the patient's reaction"}</span>
      </span>
    </div>
  );
}

import type { Catalog, Disease, PatientSettings } from "./types";

export type Level = "Easy" | "Medium" | "Hard";
export type Factor = { label: string; points: number };
export type Difficulty = { score: number; level: Level; factors: Factor[] };

const NEUTRAL = 50;
const MAX_SYMPTOM_POINTS = 15;

/**
 * Rough estimate of how hard the consultation will be (0-100).
 * - Disease: 5-45 points (how hard the diagnosis is to identify).
 * - Removed symptoms: up to 15 points (fewer clues; hallmark symptoms count double).
 * - Character: each slider adds points towards its harder end, e.g. very reserved,
 *   very outspoken or distrustful patients are harder to interview.
 */
export function estimateDifficulty(catalog: Catalog, disease: Disease, settings: PatientSettings): Difficulty {
  const factors: Factor[] = [
    { label: `${disease.name} (${disease.difficulty}/5)`, points: disease.difficulty * 10 - 5 },
  ];
  const weight = (s: { key: boolean }) => (s.key ? 2 : 1);
  const total = disease.symptoms.reduce((sum, s) => sum + weight(s), 0);
  const removed = disease.symptoms.filter((s) => !settings.symptom_ids.includes(s.id));
  if (removed.length) {
    const lost = removed.reduce((sum, s) => sum + weight(s), 0);
    factors.push({
      label: `${removed.length} symptom${removed.length > 1 ? "s" : ""} removed`,
      points: (MAX_SYMPTOM_POINTS * lost) / total,
    });
  }
  for (const trait of catalog.traits) {
    const value = settings.traits[trait.id] ?? NEUTRAL;
    const points = value < NEUTRAL
      ? (trait.weights[0] * (NEUTRAL - value)) / NEUTRAL
      : (trait.weights[1] * (value - NEUTRAL)) / NEUTRAL;
    if (points > 0.5) factors.push({ label: value < NEUTRAL ? trait.left : trait.right, points });
  }
  const score = Math.min(100, Math.round(factors.reduce((sum, f) => sum + f.points, 0)));
  const level: Level = score < 25 ? "Easy" : score < 60 ? "Medium" : "Hard";
  return { score, level, factors: factors.sort((a, b) => b.points - a.points) };
}

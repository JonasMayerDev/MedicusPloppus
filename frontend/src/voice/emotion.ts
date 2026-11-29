import { EMOTIONS, isRecord } from "./protocol";
import type { Emotion, EmotionDecisionConfig, EmotionDecisionEvent, Timer, Transcript } from "./protocol";

export const EMOTION_ICONS: Record<Emotion, string> = {
  neutral: "😐", happy: "🙂", sad: "😢", angry: "😠", fearful: "😨", skeptical: "🤨", hopeful: "🌤️",
  pain: "😣", nervous: "😟", surprised: "😮", disappointed: "😞", dead: "💀",
};
export const EMOTION_LABELS: Record<Emotion, string> = {
  neutral: "Neutral", happy: "Content", sad: "Sad", angry: "Angry", fearful: "Afraid", skeptical: "Skeptical",
  hopeful: "Hopeful", pain: "In pain", nervous: "Nervous", surprised: "Surprised",
  disappointed: "Disappointed", dead: "Deceased",
};

export class EmotionMonitor {
  private timer?: ReturnType<typeof setInterval>;
  private request?: AbortController;
  private active = false;
  private lastInput = "";
  private emotion: Emotion | null = null;
  private sequence = 0;
  private failed = false;
  private changedAt = 0;

  constructor(
    private apiKey: string,
    private readonly config: EmotionDecisionConfig,
    private readonly transcripts: () => Transcript[],
    private readonly onChange: (event: EmotionDecisionEvent) => void,
    private readonly onError: (message: string) => void,
    private readonly simulationEvents: () => string[] = () => [],
    private readonly onConsent: (actionId: string) => void = () => {},
  ) { this.emotion = config.initial_emotion ?? "neutral"; }

  start(): void {
    if (this.active || !this.apiKey) return;
    this.active = true;
    this.timer = setInterval(() => { void this.evaluate(); }, this.config.interval_ms);
  }

  stop(): void {
    this.active = false;
    clearInterval(this.timer);
    this.request?.abort();
    this.apiKey = "";
  }

  async evaluate(): Promise<void> {
    if (!this.active || this.request) return;
    // Bound repeated input costs, retaining the most recent partial and final speech.
    let remaining = 16000;
    const conversation = this.transcripts().filter((entry) => entry.text.trim()).slice(-40).reverse()
      .flatMap((entry) => {
        if (remaining <= 0) return [];
        const text = entry.text.slice(-remaining);
        remaining -= text.length;
        return [{ speaker: entry.role === "assistant" ? "patient" : "student", text,
          partial: !entry.final, interrupted: entry.interrupted }];
      }).reverse();
    const simulation_events = [...(this.config.simulation_context ?? []), ...this.simulationEvents()].slice(-20);
    if (!conversation.length && !simulation_events.length) return;
    const snapshot = JSON.stringify({ conversation, simulation_events });
    if (snapshot === this.lastInput) return;
    const controller = new AbortController();
    this.request = controller;
    const timeout: Timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch("https://api.openai.com/v1/decisions", {
        method: "POST", credentials: "omit", signal: controller.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ model: this.config.model,
          input: JSON.stringify({ patient: this.config.patient_text, previous_emotion: this.emotion, conversation, simulation_events }),
          questions: this.config.consent_question ? [this.config.question, this.config.consent_question] : [this.config.question] }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const value: unknown = await response.json();
      const answer: unknown = isRecord(value) && Array.isArray(value.answers)
        ? value.answers.find((item: unknown) => isRecord(item) && item.name === "patient_emotion") : undefined;
      if (!isRecord(answer) || answer.type !== "choice"
          || !EMOTIONS.some((emotion) => emotion === answer.choice)) throw new Error("Invalid decision response");
      if (!this.active || controller.signal.aborted) return;
      this.lastInput = snapshot;
      this.failed = false;
      const consent: unknown = isRecord(value) && Array.isArray(value.answers)
        ? value.answers.find((item: unknown) => isRecord(item) && item.name === "patient_consent") : undefined;
      if (isRecord(consent) && consent.type === "choice" && typeof consent.choice === "string" && consent.choice !== "none"
          && this.config.consent_question?.choices.some((choice) => choice.value === consent.choice)) {
        this.onConsent(consent.choice);
      }
      const probabilities: unknown[] = Array.isArray(answer.probabilities) ? answer.probabilities : [];
      const selected = probabilities.find((entry) => isRecord(entry) && entry.value === answer.choice);
      const probability = isRecord(selected) && typeof selected.probability === "number"
        && Number.isFinite(selected.probability) && selected.probability >= 0 && selected.probability <= 1 ? selected.probability : 0;
      const threshold = this.config.min_emotion_probability ?? 0;
      // Ambiguous classifications rest on the default portrait instead of inventing a mood.
      const emotion: Emotion = answer.choice !== "neutral" && probability < threshold ? "neutral" : answer.choice as Emotion;
      if (emotion === this.emotion) return;
      // Hold a mood for a moment so the display does not flicker; anger and pain may always break through.
      const dwell = this.config.min_dwell_ms ?? 0;
      if (emotion !== "neutral" && emotion !== "angry" && emotion !== "pain" && Date.now() - this.changedAt < dwell) {
        this.lastInput = "";
        return;
      }
      this.changedAt = Date.now();
      this.emotion = emotion;
      this.onChange({ type: "emotion.updated", decision_id: `emotion-${++this.sequence}`,
        emotion, model: this.config.model, sequence: this.sequence });
    } catch (error) {
      if (this.active && !this.failed) {
        this.failed = true;
        this.onError(`Emotion assessment failed (${error instanceof Error ? error.message : "network error"}). `
          + "Check model access. Audio continues; emotion assessment will retry.");
      }
    } finally {
      clearTimeout(timeout);
      this.request = undefined;
    }
  }
}

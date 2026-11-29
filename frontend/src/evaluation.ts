// Asks the model for a structured assessment from the browser (the API key never reaches our backend).
import { api } from "./api";
import type { Evaluation, EvaluationPlan } from "./api";

function outputText(value: unknown): string {
  if (typeof value !== "object" || value === null) return "";
  const output = (value as { output?: unknown }).output;
  if (!Array.isArray(output)) return "";
  for (const item of output) {
    const content = (item as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      const typed = part as { type?: unknown; text?: unknown; refusal?: unknown };
      if (typed.type === "refusal") throw new Error("The model refused to grade this conversation.");
      if (typed.type === "output_text" && typeof typed.text === "string") return typed.text;
    }
  }
  return "";
}

async function assess(apiKey: string, plan: EvaluationPlan, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST", credentials: "omit", signal,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: plan.model, instructions: plan.instructions, input: plan.input, store: false,
      text: { format: { type: "json_schema", ...plan.schema } } }),
  });
  if (!response.ok) throw new Error(`The evaluation model failed (HTTP ${response.status}). Check your API key and model access.`);
  const text = outputText(await response.json());
  try { return JSON.parse(text); } catch { throw new Error("The evaluation model returned an unreadable answer."); }
}

/** Fetches the plan, asks the model, and lets the backend score and store the result. */
export async function evaluateConsultation(id: string, apiKey: string, signal?: AbortSignal): Promise<Evaluation> {
  const plan = await api.evaluationPlan(id);
  const assessment = await assess(apiKey.trim(), plan, signal);
  return api.saveEvaluation(id, assessment);
}

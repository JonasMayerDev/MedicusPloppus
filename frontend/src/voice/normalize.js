// Native provider events become complete, versioned transcript snapshots.
export class TranscriptNormalizer {
  constructor(provider) {
    this.provider = provider;
    this.entries = new Map();
    this.live = new Map();
    this.sequence = 0;
    this.number = 0;
  }
  update(id, role, { delta = "", text, final = false, interrupted = false } = {}) {
    const old = this.entries.get(id);
    const entry = { type: "transcript", item_id: id, role,
      text: text ?? ((old?.text ?? "") + delta), final,
      interrupted: interrupted || (old?.interrupted ?? false), sequence: ++this.sequence };
    this.entries.set(id, entry);
    return entry;
  }
  event(event) {
    const type = event.type;
    if (this.provider === "gpt_live") {
      if (!["session.input_transcript.delta", "session.output_transcript.delta"].includes(type)) return [];
      const role = type === "session.input_transcript.delta" ? "user" : "assistant";
      const result = [];
      let part = this.live.get(role);
      if (!part || event.start_ms - part.end >= 1000) {
        if (part) result.push(this.update(part.id, role, { final: true }));
        part = { id: `live-${role}-${++this.number}`, end: event.end_ms };
        this.live.set(role, part);
      }
      part.end = Math.max(part.end, event.end_ms);
      result.push(this.update(part.id, role, { delta: event.delta }));
      return result;
    }
    if (type === "input_audio_buffer.speech_started") return [this.update(event.item_id, "user")];
    if (type.startsWith("conversation.item.input_audio_transcription.")) {
      if (type.endsWith(".failed")) return [];
      return [this.update(event.item_id, "user", { delta: event.delta, text: event.transcript, final: type.endsWith(".completed") })];
    }
    if (type.startsWith("response.output_audio_transcript.")) {
      return [this.update(event.item_id, "assistant", { delta: event.delta, text: event.transcript, final: type.endsWith(".done") })];
    }
    if (type === "conversation.item.truncated" && this.entries.has(event.item_id)) {
      return [this.update(event.item_id, "assistant", { final: true, interrupted: true })];
    }
    return [];
  }
  finish() {
    const updates = [];
    for (const entry of this.entries.values()) {
      if (!entry.final) updates.push(this.update(entry.item_id, entry.role, { final: true }));
    }
    return updates;
  }
}

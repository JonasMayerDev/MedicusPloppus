import { AudioIO } from "./audio.js";
import type { ClientEvent, ServerEvent } from "./protocol";

export type VoiceStatus = "idle" | "connecting" | "listening" | "speaking";

export class VoiceClient {
  private audio = new AudioIO();
  private socket: WebSocket | null = null;
  private ready = false;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private onStatus: (status: VoiceStatus) => void,
    private onEvent: (event: ServerEvent) => void,
    private onError: (message: string) => void,
  ) {}

  async start(): Promise<void> {
    this.onStatus("connecting");
    try {
      this.audio.onCaptureEnded = () => this.fail("Der Mikrofonzugriff wurde beendet.");
      await this.audio.start((audio) => {
        if (this.ready) {
          // Fail instead of allowing seconds of stale speech to accumulate.
          if (this.socket && this.socket.bufferedAmount > 240000) {
            this.fail("Die Verbindung ist zu langsam. Bitte erneut starten.");
            return;
          }
          this.send({ type: "audio.append", audio });
        }
      });
      if (this.closed) return;
      const url = new URL("/ws/voice", window.location.href);
      url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(url);
      this.socket = socket;
      this.timer = setTimeout(() => this.fail("Verbindungsaufbau abgebrochen: Zeitüberschreitung."), 35000);
      socket.onmessage = (message) => {
        if (this.closed) return;
        try {
          const event = JSON.parse(message.data) as ServerEvent;
          switch (event.type) {
            case "session.ready":
              if (event.sample_rate !== 24000) throw new Error("Audioformat stimmt nicht überein.");
              clearTimeout(this.timer);
              this.ready = true;
              this.onStatus("listening");
              break;
            case "audio.delta":
              this.audio.play(event.item_id, event.content_index, event.audio);
              break;
            case "playback.clear":
              this.send({ type: "playback.cleared", interrupt_id: event.interrupt_id, items: this.audio.clear() });
              break;
            case "speech.started": this.onStatus("speaking"); break;
            case "speech.stopped": this.onStatus("listening"); break;
            case "error": this.fail(event.message); return;
          }
          this.onEvent(event);
        } catch (error) {
          this.fail(error instanceof Error ? error.message : "Audioereignis konnte nicht verarbeitet werden.");
        }
      };
      socket.onerror = () => this.fail("Verbindung zum Voice-Backend fehlgeschlagen.");
      socket.onclose = () => {
        if (!this.closed) this.fail("Die Voice-Verbindung wurde beendet. Bitte erneut starten.");
      };
    } catch (error) {
      if (!this.closed) this.fail(error instanceof Error ? error.message : "Voice Mode konnte nicht gestartet werden.");
    }
  }

  private send(event: ClientEvent): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(event));
  }

  private fail(message: string): void {
    if (this.closed) return;
    this.onError(message);
    this.stop();
  }

  stop(): void {
    if (this.closed) return;
    this.closed = true;
    this.ready = false;
    clearTimeout(this.timer);
    this.audio.stop();
    this.send({ type: "stop" });
    this.socket?.close(1000, "Voice mode stopped");
    this.socket = null;
    this.onStatus("idle");
  }
}

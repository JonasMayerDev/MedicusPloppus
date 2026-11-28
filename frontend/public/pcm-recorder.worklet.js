// Web Audio capture/chunking adapted from xAI's voice-agent-web example.
// See THIRD_PARTY_NOTICES.md. The context runs at 24 kHz, mono PCM16 LE.
class PCMRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new ArrayBuffer(4800); // 100 ms
    this.view = new DataView(this.chunk);
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (const value of input) {
      const sample = Math.max(-1, Math.min(1, value));
      this.view.setInt16(this.offset * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
      if (++this.offset === 2400) {
        this.port.postMessage(this.chunk, [this.chunk]);
        this.chunk = new ArrayBuffer(4800);
        this.view = new DataView(this.chunk);
        this.offset = 0;
      }
    }
    // The output remains silent: microphone audio must never feed the speakers.
    return true;
  }
}
registerProcessor("pcm-recorder", PCMRecorder);

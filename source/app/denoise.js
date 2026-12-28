// Strong noise cancellation for the microphone, using RNNoise (a neural network
// trained to separate speech from background noise: fans, traffic, keyboards,
// other people far away). It runs on this computer, with no internet.
//
// RNNoise works on 10 ms frames of 48 kHz audio. Microphone blocks here are 16 kHz
// (or 24 kHz), so each block is raised to 48 kHz, cleaned, and brought back down.

let load;
let loadError = "";
function engine() {
  if (load === undefined) {
    try {
      load = require("./vendor/rnnoise-sync.js")();
    } catch (error) {
      load = null;
      loadError = error instanceof Error ? error.message : String(error);
    }
  }
  return load;
}

class Denoiser {
  constructor(rate) {
    this.rate = rate;
    this.factor = 48000 / rate;
    this.m = Number.isInteger(this.factor) && this.factor >= 1 ? engine() : null;
    this.vad = 0;
    if (!this.m) return;
    this.state = this.m._rnnoise_create();
    this.pointer = this.m._malloc(480 * 4);
    this.index = this.pointer >> 2;
    this.prev = 0;
  }
  get ready() {
    return !!this.m;
  }
  static available() {
    return !!engine();
  }
  static why() {
    engine();
    return loadError;
  }
  // Takes and returns 16-bit mono PCM of the same length.
  process(data) {
    if (!this.m) return data;
    const factor = this.factor;
    const frame = 480 / factor; // input samples per RNNoise frame
    const count = data.length / 2;
    if (!Number.isInteger(frame) || count % frame !== 0) return data;
    const out = Buffer.alloc(data.length);
    const heap = this.m.HEAPF32;
    for (let start = 0; start < count; start += frame) {
      // Raise to 48 kHz by straight-line interpolation.
      for (let i = 0; i < frame; i++) {
        const now = data.readInt16LE((start + i) * 2);
        const before = i === 0 ? this.prev : data.readInt16LE((start + i - 1) * 2);
        for (let k = 0; k < factor; k++)
          heap[this.index + i * factor + k] =
            (before + ((now - before) * (k + 1)) / factor) / 32768;
      }
      this.prev = data.readInt16LE((start + frame - 1) * 2);
      this.vad = this.m._rnnoise_process_frame(this.state, this.pointer, this.pointer);
      // Back to the microphone rate: average each group of samples.
      for (let i = 0; i < frame; i++) {
        let sum = 0;
        for (let k = 0; k < factor; k++) sum += heap[this.index + i * factor + k];
        out.writeInt16LE(
          Math.max(-32768, Math.min(32767, Math.round((sum / factor) * 32768))),
          (start + i) * 2,
        );
      }
    }
    return out;
  }
  close() {
    if (!this.m) return;
    this.m._rnnoise_destroy(this.state);
    this.m._free(this.pointer);
    this.m = null;
  }
}
module.exports = { Denoiser };

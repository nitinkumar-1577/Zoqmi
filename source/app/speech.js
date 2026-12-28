// The renderer sends 20 ms mono PCM16 blocks at the provider’s native rate.
function wave(data, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write("RIFF");
  h.writeUInt32LE(data.length + 36, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return "data:audio/wav;base64," + Buffer.concat([h, data]).toString("base64");
}
const voice = require("./voice");
const { Denoiser } = require("./denoise");
function level(data) {
  let power = 0;
  for (let i = 0; i < data.length; i += 2) power += data.readInt16LE(i) ** 2;
  return Math.sqrt(power / Math.max(1, data.length / 2));
}
// The original fixed limit (380) never heard quiet laptop or Bluetooth microphones.
// The limit now follows the room: about 2.6x the background level, kept between
// 110 and 700. Pass no floor to get the old fixed behaviour.
function isLoud(data, floor) {
  const limit =
    floor === undefined ? 380 : Math.min(700, Math.max(110, floor * 2.6));
  return level(data) > limit;
}
// Quiet recordings are hard for Whisper. Raise them to a healthy level before
// recognition, never more than 12x and never into clipping.
function boost(data) {
  let peak = 0;
  for (let i = 0; i < data.length; i += 2)
    peak = Math.max(peak, Math.abs(data.readInt16LE(i)));
  if (peak < 40 || peak > 9000) return data;
  const gain = Math.min(12, 16000 / peak);
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 2)
    out.writeInt16LE(
      Math.max(-32768, Math.min(32767, Math.round(data.readInt16LE(i) * gain))),
      i,
    );
  return out;
}
function noTranscript(client) {
  // Clear any provisional words so they don't look like an accepted command.
  client.partial?.("");
  // Speech that did not start with the assistant's name is ignored without a message.
  if (require("./wake").takeIgnored() && client.quiet) return client.quiet();
  if (client.missed) return client.missed();
  const message = "Whisper didn’t recognize a command. Try again or type it.";
  client.done(client.tr?.(message) ?? message);
}
class Speech {
  constructor(start, submit, prepare, rate = 24000) {
    this.rate = rate;
    // Running estimate of the background level, learned while nobody speaks.
    this.floor = 60;
    this.cleaner = null;
    this.pauseBlocks = 18;
    this.prepare = prepare;
    this.start = start;
    this.submit = submit;
    this.reset();
  }
  useLocalTranscription(recognize, onPartial) {
    this.pauseBlocks = 13;
    this.recognize = recognize;
    this.onPartial = onPartial;
  }
  discardTranscript() {
    this.pending?.controller.abort();
    this.pending = null;
  }
  discardPartial() {
    this.partialRequest?.controller.abort();
    this.partialRequest = null;
  }
  startPartial() {
    if (!this.onPartial || this.parts.length < 12 || this.parts.length > 150)
      return;
    const controller = new AbortController();
    const request = { controller };
    this.partialRequest = request;
    this.recognize(
      wave(boost(Buffer.concat(this.parts)), this.rate),
      controller.signal,
    )
      .then((text) => {
        if (this.partialRequest === request && text && text.trim())
          this.onPartial(text.trim());
      })
      .catch(() => {})
      .finally(() => {
        if (this.partialRequest === request) this.partialRequest = null;
      });
  }
  async transcript(audio, signal, pending) {
    if (pending) {
      const text = await pending.result;
      signal.throwIfAborted();
      if (pending.timeout) throw pending.timeout;
      if (text) return text;
    }
    return this.recognize(audio, signal);
  }
  reset() {
    this.discardTranscript();
    this.discardPartial();
    this.partialBlocks = 0;
    this.attempts = 0;
    this.parts = [];
    this.loud = 0;
    this.quiet = 0;
    this.active = false;
  }
  // Strong noise cancellation (RNNoise), when it is switched on and available.
  clean(data) {
    if (!voice.state.noise) return data;
    if (this.cleaner === null) this.cleaner = new Denoiser(this.rate);
    if (!this.cleaner.ready) return data;
    try {
      return this.cleaner.process(data);
    } catch {
      this.cleaner.close();
      this.cleaner = { ready: false };
      return data;
    }
  }
  push(bytes) {
    const incoming = Buffer.from(bytes);
    if (incoming.length !== this.rate / 25) return;
    const data = this.clean(incoming);
    const loud = isLoud(data, this.floor);
    if (!this.active && !loud) {
      const heard = level(data);
      this.floor = Math.min(400, Math.max(20, this.floor * 0.97 + heard * 0.03));
    }
    this.parts.push(data);
    if (!this.active) {
      if (this.parts.length > 14) this.parts.shift();
      this.loud = loud ? this.loud + 1 : 0;
      if (this.loud >= 4) {
        const prefix = this.parts;
        this.start();
        this.parts = prefix;
        this.active = true;
        this.partialBlocks = 0;
      }
    } else {
      if (loud && this.pending) this.discardTranscript();
      if (!loud) this.discardPartial();
      if (loud && !this.partialRequest) {
        this.partialBlocks++;
        if (this.partialBlocks >= 15) {
          this.partialBlocks = 0;
          this.startPartial();
        }
      }
      this.quiet = loud ? 0 : this.quiet + 1;
      // Hide the bar while waiting for the end of speech. The screenshot itself
      // is still acquired at submission so a resumed sentence gets a fresh view.
      if (this.quiet === this.pauseBlocks - 7) {
        this.prepare?.();
        // Only Whisper can start early. Keep every action, screenshot and
        // remote request behind the normal end-of-speech boundary.
        // Limit repeat work on the local server during longer dictation.
        if (this.recognize && this.parts.length <= 150 && this.attempts < 2) {
          this.attempts++;
          const controller = new AbortController();
          const clip = wave(boost(Buffer.concat(this.parts)), this.rate);
          // A timed-out clip already used the full Whisper budget. Report it
          // only if this pause ends the sentence. Other failures can retry.
          const pending = { controller };
          pending.result = this.recognize(clip, controller.signal).catch(
            (error) => {
              if (error?.cause?.name === "TimeoutError")
                pending.timeout = error;
            },
          );
          this.pending = pending;
        }
      }
      if (this.quiet >= this.pauseBlocks || this.parts.length >= 1500) {
        // The submitted turn now owns cancellation of the local request.
        const pending = this.pending;
        this.pending = null;
        const audio = wave(boost(Buffer.concat(this.parts)), this.rate);
        this.reset();
        this.submit(audio, pending);
      }
    }
  }
}
module.exports = { Speech, wave, isLoud, level, boost, noTranscript };

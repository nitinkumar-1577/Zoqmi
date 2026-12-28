const test = require("node:test");
const assert = require("node:assert/strict");
const { recordVoiceClip } = require("./voice-recording");

function environment(sampleRate = 16000) {
  const tracks = [{ readyState: "live", stop() { this.readyState = "ended"; } }];
  let context;
  class FakeAudioContext {
    constructor() {
      this.sampleRate = sampleRate;
      this.state = "running";
      this.destination = {};
      this.audioWorklet = { addModule: async () => {} };
      context = this;
    }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    async resume() {}
    async close() { this.state = "closed"; }
  }
  class FakeAudioWorkletNode {
    constructor() {
      this.port = { onmessage: null };
      this.timer = setInterval(() => {
        this.port.onmessage?.({ data: new ArrayBuffer(640) });
      }, 4);
    }
    connect() {}
    disconnect() { clearInterval(this.timer); }
  }
  const stream = {
    getAudioTracks: () => tracks,
    getTracks: () => tracks,
  };
  return {
    tracks,
    getContext: () => context,
    navigator: { mediaDevices: { getUserMedia: async () => stream } },
    window: { AudioContext: FakeAudioContext },
    AudioContext: FakeAudioContext,
    AudioWorkletNode: FakeAudioWorkletNode,
    btoa: (value) => Buffer.from(value, "binary").toString("base64"),
  };
}

test("voice recorder captures 16 kHz PCM and always releases the microphone", async () => {
  const env = environment();
  const names = ["navigator", "window", "AudioContext", "AudioWorkletNode", "btoa"];
  const old = Object.fromEntries(names.map((name) => [name, globalThis[name]]));
  for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: env[name] });
  try {
    const encoded = await recordVoiceClip(120, false);
    const pcm = Buffer.from(encoded, "base64");
    assert.ok(pcm.length >= 16000 * 2 * 0.12);
    assert.equal(pcm.length % 640, 0);
    assert.equal(env.tracks[0].readyState, "ended");
    assert.equal(env.getContext().state, "closed");
  } finally {
    for (const name of names) {
      if (old[name] === undefined) delete globalThis[name];
      else Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: old[name] });
    }
  }
});

test("voice recorder refuses a non-16 kHz stream and still releases it", async () => {
  const env = environment(44100);
  const names = ["navigator", "window", "AudioContext", "AudioWorkletNode", "btoa"];
  const old = Object.fromEntries(names.map((name) => [name, globalThis[name]]));
  for (const name of names) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: env[name] });
  try {
    await assert.rejects(recordVoiceClip(100), /16 kHz/);
    assert.equal(env.tracks[0].readyState, "ended");
    assert.equal(env.getContext().state, "closed");
  } finally {
    for (const name of names) {
      if (old[name] === undefined) delete globalThis[name];
      else Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: old[name] });
    }
  }
});

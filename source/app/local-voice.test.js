const test = require("node:test");
const assert = require("node:assert/strict");
const { createLocalVoiceClient } = require("./local-voice");

class FakeSpeech {
  constructor(start, submit, prepare, rate) {
    this.submit = submit;
    this.rate = rate;
    this.resetCount = 0;
    this.closeCount = 0;
  }
  useLocalTranscription(recognize, partial) {
    this.recognize = recognize;
    this.partialCallback = partial;
  }
  async transcript(audio, signal, pending) {
    return this.recognize(audio, signal, pending);
  }
  push(bytes) { this.lastBytes = bytes; }
  reset() { this.resetCount++; }
  close() { this.closeCount++; }
}

test("local voice client transcribes locally and routes text without an AI provider", async () => {
  const calls = [];
  const client = createLocalVoiceClient({
    SpeechImpl: FakeSpeech,
    ready: async () => "local-whisper-ready",
    transcribe: async (audio) => "open calculator",
    run: async (text) => calls.push(text),
    ui: (...args) => calls.push(args),
    finish: (...args) => calls.push(args),
    fail: (message) => { throw Error(message); },
    tr: (text) => text,
  });
  assert.equal(client.rate, 16000);
  assert.equal(await client.voiceReady(), "local-whisper-ready");
  client.audio(Buffer.alloc(640));
  assert.equal(client.speech.lastBytes.length, 640);
  await client.speech.submit("local-wav", null);
  assert.deepEqual(calls, ["open calculator"]);
  client.close();
  assert.equal(client.speech.closeCount, 1);
});

test("local voice client does not run an empty or unrecognized transcript", async () => {
  const calls = [];
  const client = createLocalVoiceClient({
    SpeechImpl: FakeSpeech,
    ready: async () => {},
    transcribe: async () => "",
    run: async (text) => calls.push(text),
    ui: (...args) => calls.push(args),
    finish: (...args) => calls.push(args),
    fail: (message) => calls.push(["error", message]),
    tr: (text) => text,
  });
  await client.speech.submit("wav", null);
  assert.ok(calls.some((call) => Array.isArray(call) && call[1] === "missed"));
  assert.equal(calls.some((call) => call === ""), false);
});

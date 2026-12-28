const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createSpeaker, average, cosine, pcmFromWave } = require("./speaker");

function mockSpeaker() {
  const pcm = Buffer.alloc(16000 * 2);
  const fakeModel = {
    createStream() {
      return {
        samples: null,
        acceptWaveform({ sampleRate, samples }) {
          assert.equal(sampleRate, 16000);
          this.samples = samples;
        },
      };
    },
    isReady(stream) {
      return stream.samples?.length >= 9600;
    },
    compute() {
      return new Float32Array(256).fill(0.25);
    },
  };
  const speaker = createSpeaker({
    fsImpl: { existsSync: () => true },
    pathImpl: path,
    resourcesPath: "/resources",
    dirname: "/app",
    loadRuntime: () => ({
      SpeakerEmbeddingExtractor: class {
        constructor(config) {
          assert.equal(config.provider, "cpu");
          assert.equal(config.numThreads, 1);
          return fakeModel;
        }
      },
    }),
  });
  return { speaker, pcm };
}

function wave(pcm, rate = 16000, channels = 1) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return "data:audio/wav;base64," + Buffer.concat([header, pcm]).toString("base64");
}

test("speaker enrollment creates a finite 256-value local voice print", () => {
  const { speaker, pcm } = mockSpeaker();
  assert.equal(speaker.available(), true);
  const print = speaker.embed(pcm);
  assert.equal(print.length, 256);
  assert.ok(print.every(Number.isFinite));
  assert.equal(speaker.matches(pcm, print, 0.5), true);
});

test("speaker matching fails closed when the model or enrollment is missing", () => {
  const unavailable = createSpeaker({
    fsImpl: { existsSync: () => false },
    pathImpl: path,
    resourcesPath: undefined,
    dirname: "/app",
    loadRuntime: () => { throw Error("must not load without a model"); },
  });
  assert.equal(unavailable.available(), false);
  assert.match(unavailable.why(), /model/i);
  assert.equal(unavailable.matches(Buffer.alloc(32000), Array(256).fill(0.25)), false);

  const { speaker, pcm } = mockSpeaker();
  assert.equal(speaker.matches(pcm, null), false);
  assert.equal(speaker.matches(Buffer.alloc(100), Array(256).fill(0.25)), false);
  assert.equal(speaker.matches(pcm, Array(128).fill(0.25)), false);
});

test("voice prints average and cosine reject incompatible or invalid vectors", () => {
  const mean = average([Array(256).fill(1), Array(256).fill(3)]);
  assert.equal(mean.length, 256);
  assert.equal(mean[0], 2);
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([1], [1, 2]), -1);
  assert.throws(() => average([[1, 2], [1]]), /compatible/);
});

test("WAV parser validates format and resamples mono PCM to 16 kHz", () => {
  const input = Buffer.alloc(480 * 2);
  for (let i = 0; i < 480; i++) input.writeInt16LE(i - 240, i * 2);
  const pcm = pcmFromWave(wave(input, 24000));
  assert.equal(pcm.length, 320 * 2);
  assert.equal(pcmFromWave("not a wave"), null);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const { loudness } = require("./wave");

test("microphone loudness distinguishes silence from clear speech", () => {
  const silence = Buffer.alloc(960);
  const speech = Buffer.alloc(960);
  for (let i = 0; i < speech.length; i += 2) {
    const sample = Math.round(5000 * Math.sin((2 * Math.PI * 220 * (i / 2)) / 24000));
    speech.writeInt16LE(sample, i);
  }
  assert.ok(loudness(silence) < 0.1);
  assert.ok(loudness(speech) > 0.5);
});

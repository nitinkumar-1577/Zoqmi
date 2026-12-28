const test = require("node:test");
const assert = require("node:assert/strict");
const speaker = require("./speaker");

const modelReady = speaker.available();

test("the bundled speaker-recognition model and runtime load", (t) => {
  if (!modelReady) {
    if (process.env.ZOQMI_REQUIRE_SPEAKER_MODEL === "1")
      assert.equal(modelReady, true, speaker.why());
    t.skip("The model is downloaded by the Windows release build, not the source-only MCP check.");
  }
  assert.equal(modelReady, true, speaker.why());
});

test("speaker matching fails closed without an enrolled profile", () => {
  assert.equal(speaker.matches(Buffer.alloc(16000 * 2), null, 0.5), false);
});

test("speaker matching fails closed for clips too short to verify", () => {
  assert.equal(
    speaker.matches(Buffer.alloc(16000 * 2), new Array(256).fill(0), 0.5),
    false,
  );
});

test("speaker embedding is finite for a multi-second microphone-shaped signal", (t) => {
  if (!modelReady) return t.skip("Speaker model is not present in this source-only test run.");
  const pcm = Buffer.alloc(16000 * 2 * 3);
  for (let i = 0; i < pcm.length / 2; i++) {
    const time = i / 16000;
    const envelope = 0.55 + 0.45 * Math.sin(2 * Math.PI * 1.7 * time);
    const sample = Math.round(
      5000 * envelope *
        (0.55 * Math.sin(2 * Math.PI * 135 * time) +
          0.3 * Math.sin(2 * Math.PI * 270 * time) +
          0.15 * Math.sin(2 * Math.PI * 405 * time)),
    );
    pcm.writeInt16LE(sample, i * 2);
  }
  const embedding = speaker.embed(pcm);
  assert.ok(Array.isArray(embedding) && embedding.length >= 64);
  assert.ok(embedding.every(Number.isFinite));
});

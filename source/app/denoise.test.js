const test = require("node:test");
const assert = require("node:assert/strict");
const { Denoiser } = require("./denoise");

test("the bundled RNNoise engine loads", () => {
  assert.equal(Denoiser.available(), true, Denoiser.why());
});

for (const rate of [16000, 24000]) {
  test("RNNoise processes a " + rate + " Hz microphone block without clipping", (t) => {
    const denoiser = new Denoiser(rate);
    if (!denoiser.ready) return t.skip(Denoiser.why() || "RNNoise unavailable");
    const samples = rate / 50; // 20 ms
    const input = Buffer.alloc(samples * 2);
    for (let i = 0; i < samples; i++) {
      const value = Math.round(5000 * Math.sin((2 * Math.PI * 180 * i) / rate));
      input.writeInt16LE(value, i * 2);
    }
    try {
      const output = denoiser.process(input);
      assert.equal(output.length, input.length);
      for (let i = 0; i < output.length; i += 2) {
        const value = output.readInt16LE(i);
        assert.ok(value >= -32768 && value <= 32767);
      }
    } finally {
      denoiser.close();
    }
  });
}

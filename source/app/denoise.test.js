const test = require("node:test");
const assert = require("node:assert/strict");
const { Denoiser } = require("./denoise");

test("RNNoise initializes and processes 20 ms mono blocks at supported rates", () => {
  const cleaner = new Denoiser(16000);
  try {
    assert.equal(cleaner.ready, true, "bundled RNNoise WASM should initialize");
    const input = Buffer.alloc(640);
    const output = cleaner.process(input);
    assert.equal(output.length, input.length);
    assert.ok(output instanceof Buffer);
  } finally {
    cleaner.close();
  }
});

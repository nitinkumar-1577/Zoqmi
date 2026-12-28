const test = require("node:test");
const assert = require("node:assert/strict");
const { Speech, Room, power } = require("./speech");

function block(sample) {
  const data = Buffer.alloc(640);
  for (let i = 0; i < data.length; i += 2) data.writeInt16LE(sample, i);
  return data;
}

test("adaptive room detector learns steady fan-like noise and keeps clear speech audible", () => {
  const room = new Room();
  const background = block(600);
  for (let i = 0; i < 160; i++) room.loud(background, false);
  assert.ok(room.floor > 0);
  assert.ok(room.limit > 380 ** 2);
  assert.equal(room.loud(background, false), false);
  assert.equal(room.loud(block(4000), false), true);
  assert.equal(power(background), 600 ** 2);
});

test("one sharp keyboard-like peak does not trigger speech in a noisy room", () => {
  const room = new Room();
  for (let i = 0; i < 160; i++) room.loud(block(600), false);
  const click = Buffer.alloc(640);
  click.writeInt16LE(32767, 0);
  assert.equal(room.loud(click, true), false);
});

test("slow partial Whisper previews are throttled for the rest of that utterance", async () => {
  const speech = new Speech(() => {}, () => {}, () => {}, 16000);
  let calls = 0;
  speech.useLocalTranscription(
    async () => {
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 350));
      return "hello";
    },
    () => {},
  );
  speech.parts = Array.from({ length: 12 }, () => Buffer.alloc(640));
  speech.startPartial();
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(calls, 1);
  assert.equal(speech.previewSlow, true);
  speech.startPartial();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(calls, 1);
  speech.reset();
  assert.equal(speech.previewSlow, false);
  speech.close();
});

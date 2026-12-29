const test = require("node:test");
const assert = require("node:assert/strict");
const wake = require("./wake");

test("recognizes Hey ZOQMI and removes the wake phrase before running the command", () => {
  wake.configure({ name: "ZOQMI", gate: false });
  assert.equal(wake.find("Hey ZOQMI open Chrome"), 2);
  assert.equal(wake.filter("Hey ZOQMI open Chrome", 1000), "open Chrome");
});

test("recognizes a custom saved wake name", () => {
  wake.configure({ name: "Jarvis", gate: false });
  assert.equal(wake.find("Hey Jarvis open Chrome"), 2);
  assert.equal(wake.filter("Hey Jarvis open Chrome", 2000), "open Chrome");
});

test("recognizes the default name spoken in Hindi", () => {
  wake.configure({ name: "ZOQMI", gate: false });
  assert.equal(wake.find("हे ज़ोक्मी क्रोम खोलो"), 2);
  assert.equal(wake.filter("हे ज़ोक्मी क्रोम खोलो", 3000), "क्रोम खोलो");
});

test("supports a short custom wake name with an exact phonetic match", () => {
  wake.configure({ name: "Ava", gate: false });
  assert.equal(wake.find("Hey Ava open settings"), 2);
  assert.equal(wake.filter("Hey Ava open settings", 4000), "open settings");
});

test("recognizes a wake name split into multiple recognized words", () => {
  wake.configure({ name: "ZOQMI", gate: false });
  assert.equal(wake.find("Hey Zoq Mi open Chrome"), 3);
  assert.equal(wake.filter("Hey Zoq Mi open Chrome", 5000), "open Chrome");
});


test("recognizes common speech-to-text variants of the saved Jarvis name", () => {
  wake.configure({ name: "Jarvis", gate: false });
  assert.equal(wake.find("Hey Jarvish open Chrome"), 2);
  assert.equal(wake.filter("हे जार्विस क्रोम खोलो", 6000), "क्रोम खोलो");
});


test("accepts Hey Jarvis and Hey ZOQMI even when another wake name is saved", () => {
  wake.configure({ name: "Computer", gate: false });
  assert.equal(wake.filter("Hey Jarvis open Chrome", 7000), "open Chrome");
  assert.equal(wake.filter("Hey ZOQMI open Settings", 8000), "open Settings");
});

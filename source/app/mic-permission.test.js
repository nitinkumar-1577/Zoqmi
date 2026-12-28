const test = require("node:test");
const assert = require("node:assert/strict");
const { canGrantMicrophone } = require("./mic-permission");

const listener = {};
const bar = {};
const base = {
  permission: "media",
  mediaTypes: ["audio"],
  listener,
  bar,
};

test("grants audio only to the hidden wake listener when enabled", () => {
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: true }), true);
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: false }), false);
});

test("grants audio to the bar only during an active voice session or setup", () => {
  assert.equal(canGrantMicrophone({ ...base, webContents: bar, liveVoice: true }), true);
  assert.equal(canGrantMicrophone({ ...base, webContents: bar, setupActive: true }), true);
  assert.equal(canGrantMicrophone({ ...base, webContents: bar }), false);
});

test("never grants camera, mixed audio/video, or untrusted windows", () => {
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: true, mediaTypes: ["video"] }), false);
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: true, mediaTypes: ["audio", "video"] }), false);
  assert.equal(canGrantMicrophone({ ...base, webContents: {}, listening: true }), false);
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: true, permission: "camera" }), false);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const { canGrantMicrophone, canGrantDisplayCapture } = require("./mic-permission");

const listener = {};
const bar = {};
const setupWindow = {};
const base = {
  permission: "media",
  mediaTypes: ["audio"],
  listener,
  bar,
  setupWindow,
};

test("grants audio only to the hidden wake listener when enabled", () => {
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: true }), true);
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: false }), false);
});

test("grants audio to the bar only during an active voice session or setup", () => {
  assert.equal(canGrantMicrophone({ ...base, webContents: bar, liveVoice: true }), true);
  assert.equal(canGrantMicrophone({ ...base, webContents: bar, voiceEnrollmentActive: true }), true);
  assert.equal(canGrantMicrophone({ ...base, webContents: bar, setupActive: true }), false);
  assert.equal(canGrantMicrophone({ ...base, webContents: bar }), false);
  assert.equal(canGrantMicrophone({ ...base, webContents: setupWindow, setupActive: true }), true);
  assert.equal(canGrantMicrophone({ ...base, webContents: setupWindow, setupActive: false }), false);
});

test("permission checks accept Electron's singular mediaType field", () => {
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: true, mediaTypes: undefined, mediaType: "audio" }), true);
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: true, mediaTypes: undefined, mediaType: "video" }), false);
});

test("screen capture remains restricted to the visible bar", () => {
  assert.equal(canGrantDisplayCapture({ webContents: bar, permission: "display-capture", bar }), true);
  assert.equal(canGrantDisplayCapture({ webContents: listener, permission: "display-capture", bar }), false);
});

test("never grants camera, mixed audio/video, or untrusted windows", () => {
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: true, mediaTypes: ["video"] }), false);
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: true, mediaTypes: ["audio", "video"] }), false);
  assert.equal(canGrantMicrophone({ ...base, webContents: {}, listening: true }), false);
  assert.equal(canGrantMicrophone({ ...base, webContents: listener, listening: true, permission: "camera" }), false);
});

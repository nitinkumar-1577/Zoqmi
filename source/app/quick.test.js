const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("./quick");
const { local } = require("./commands");
const { numberCommand } = require("./controls/numbers");

test("What you can say: local actions do not require an AI provider", () => {
  assert.deepEqual(parse("Scroll down").step, { action: "scroll", dy: 600 });
  assert.deepEqual(parse("Open Calculator").step, { action: "open", text: "calculator" });
  assert.deepEqual(local("Press Command A", "en", "win32"), { action: "press", text: "primary+a" });
  assert.deepEqual(local("Type Hello", "en", "win32"), { action: "type", text: "Hello" });
  assert.equal(numberCommand("Show numbers"), "show");
  assert.equal(parse("Take a screenshot").step.action, "copy_region");
  assert.deepEqual(local("Record 10", "en", "win32"), { action: "record", seconds: 10 });
});

test("local search, volume, time and date phrases are parsed without AI", () => {
  assert.match(parse("search for weather").arg, /google\.com\/search\?q=weather/);
  assert.equal(parse("volume up").name, "key");
  assert.equal(parse("time kya hai").name, "time");
  assert.equal(parse("aaj ki date").name, "date");
  assert.equal(parse("play music").name, "key");
});

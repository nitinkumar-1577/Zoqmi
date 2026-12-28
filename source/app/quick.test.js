const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("./quick");

test("simple local commands do not need an AI provider", () => {
  assert.deepEqual(parse("open calculator"), {
    kind: "step",
    step: { action: "open", text: "calculator" },
  });
  assert.deepEqual(parse("scroll down"), {
    kind: "step",
    step: { action: "scroll", dy: 600 },
  });
  assert.equal(parse("what time is it").name, "time");
  assert.equal(parse("today date").name, "date");
  assert.equal(parse("aaj ki date").name, "date");
});

test("unclear or multi-step requests are left for the assistant", () => {
  assert.equal(parse("open calculator and type 123"), null);
  assert.equal(parse("maybe do something useful"), null);
});

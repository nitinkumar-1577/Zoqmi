const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { candidates, findChrome } = require("./chrome");

test("checks per-user and machine-wide Windows Chrome install locations", () => {
  const paths = candidates({
    LOCALAPPDATA: "C:\\Users\\Test\\AppData\\Local",
    PROGRAMFILES: "C:\\Program Files",
    "PROGRAMFILES(X86)": "C:\\Program Files (x86)",
  }, "C:\\Users\\Test");
  assert.equal(paths[0], path.join("C:\\Users\\Test\\AppData\\Local", "Google", "Chrome", "Application", "chrome.exe"));
  assert.ok(paths.some((file) => file.includes("Program Files")));
});

test("finds Chrome in a known install location without using PATH", async () => {
  const expected = path.join("C:\\Users\\Test\\AppData\\Local", "Google", "Chrome", "Application", "chrome.exe");
  const found = await findChrome({
    env: { LOCALAPPDATA: "C:\\Users\\Test\\AppData\\Local" },
    home: "C:\\Users\\Test",
    exists: (file) => file === expected,
    exec: async () => { throw new Error("PATH should not be queried"); },
  });
  assert.equal(found, expected);
});

test("falls back to where.exe for a custom Chrome location", async () => {
  const expected = "D:\\Apps\\Chrome\\chrome.exe";
  const found = await findChrome({
    env: {},
    home: "C:\\Users\\Test",
    exists: (file) => file === expected,
    exec: async () => ({ stdout: expected + "\r\n" }),
  });
  assert.equal(found, expected);
});

test("returns null when Chrome is not installed", async () => {
  const found = await findChrome({
    env: {},
    home: "C:\\Users\\Test",
    exists: () => false,
    exec: async () => ({ stdout: "" }),
  });
  assert.equal(found, null);
});

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const folder = path.resolve(
  process.argv[2] || path.join(__dirname, "../vendor/llama/win-x64"),
);
const binary = path.join(folder, "llama-server.exe");
assert.ok(fs.existsSync(binary), "Missing packaged llama-server.exe in " + folder);
assert.ok(fs.existsSync(path.join(folder, "LICENSE")), "Missing llama server license.");
const result = spawnSync(binary, ["--version"], {
  cwd: folder,
  encoding: "utf8",
  windowsHide: true,
  timeout: 15000,
});
assert.equal(result.error, undefined, result.error?.message);
assert.equal(result.signal, null, "llama-server stopped unexpectedly.");
assert.equal(result.status, 0, (result.stderr || result.stdout || "llama-server --version failed").trim());
// Some Windows builds return a successful status without printing a version string.
console.log("Packaged llama-server executable passed its version/startup check.");

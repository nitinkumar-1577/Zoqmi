// Resolve Chrome explicitly on Windows instead of relying on PATH.
// Per-user installs are common, so check LocalAppData before machine-wide paths.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

function candidates(env = process.env, home = os.homedir()) {
  const roots = [
    env.LOCALAPPDATA,
    env.PROGRAMFILES,
    env["PROGRAMFILES(X86)"],
    env.PROGRAMW6432,
    path.join(home, "AppData", "Local"),
  ].filter(Boolean);
  return [...new Set(roots)].map((root) =>
    path.join(root, "Google", "Chrome", "Application", "chrome.exe"),
  );
}

async function findChrome({
  env = process.env,
  home = os.homedir(),
  exists = fs.existsSync,
  exec = promisify(execFile),
} = {}) {
  for (const file of candidates(env, home)) {
    try {
      if (exists(file)) return file;
    } catch {
      // Continue to the next known install location.
    }
  }
  // Portable/custom installations may be registered in PATH instead.
  try {
    const result = await exec("where.exe", ["chrome.exe"], { windowsHide: true });
    const found = String(result?.stdout || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && exists(line));
    if (found) return found;
  } catch {
    // Return a useful install-not-found error at the call site.
  }
  return null;
}

module.exports = { candidates, findChrome };

const test = require("node:test");
const assert = require("node:assert/strict");
const { findUpdate, installsItself, verifyManifest, Updates } = require("./updates");

const file = "ZOQMI-1.1.2-win-x64-Setup.exe";
const manifest = {
  version: "1.1.2",
  files: [{ url: file, sha512: "A".repeat(86) + "==" }],
};

test("Windows self-update accepts writable installed and extracted app folders", () => {
  assert.equal(
    installsItself({
      platform: "win32",
      execPath: "C:\\Users\\Test\\Apps\\ZOQMI\\ZOQMI.exe",
      writable: () => true,
    }),
    true,
  );
  assert.equal(
    installsItself({
      platform: "win32",
      execPath: "C:\\Users\\Test\\Apps\\ZOQMI\\ZOQMI.exe",
      writable: () => false,
    }),
    false,
  );
});

test("findUpdate selects a complete Windows installer release", () => {
  const update = findUpdate(
    [{
      tag_name: "v1.1.2",
      draft: false,
      prerelease: false,
      assets: [
        { name: file, state: "uploaded" },
        { name: "latest.yml", state: "uploaded" },
      ],
    }],
    "1.1.1",
    "win32",
    "x64",
  );
  assert.deepEqual(update, { version: "1.1.2", file, automatic: true });
});

test("findUpdate ignores a release without updater metadata", () => {
  const update = findUpdate(
    [{
      tag_name: "v1.1.2",
      draft: false,
      prerelease: false,
      assets: [{ name: file, state: "uploaded" }],
    }],
    "1.1.1",
    "win32",
    "x64",
  );
  assert.deepEqual(update, { version: "1.1.2", file, automatic: false });
});

test("verifyManifest accepts only matching version, installer and SHA-512", () => {
  assert.doesNotThrow(() => verifyManifest(manifest, { version: "1.1.2", file }));
  assert.throws(
    () => verifyManifest({ ...manifest, version: "1.1.1" }, { version: "1.1.2", file }),
    /manifest does not match/,
  );
  assert.throws(
    () => verifyManifest({ ...manifest, files: [{ url: file, sha512: "bad" }] }, { version: "1.1.2", file }),
    /manifest does not match/,
  );
});

test("manual Check now downloads and restarts without a second confirmation", async () => {
  let downloaded = false;
  let restarted = false;
  let feed;
  const engine = {
    autoDownload: true,
    on() {},
    setFeedURL(value) { feed = value; },
    async checkForUpdates() {
      return { isUpdateAvailable: true, updateInfo: manifest };
    },
    async downloadUpdate() { downloaded = true; },
    quitAndInstall() {},
  };
  const updates = new Updates({
    app: { isPackaged: true, getVersion: () => "1.1.1" },
    ask: async () => { throw Error("Manual update should not ask for another confirmation"); },
    shell: { openExternal() {} },
    busy: () => false,
    beforeRestart() {},
    platform: "win32",
    arch: "x64",
    installs: () => true,
    engine: () => engine,
    downloadWindows: async ({ url, sha512 }) => {
      assert.ok(url.endsWith("ZOQMI-1.1.2-win-x64-Setup.exe"));
      assert.equal(sha512, manifest.files[0].sha512);
      downloaded = true;
      return "C:\\Temp\\ZOQMI-1.1.2-win-x64-Setup.exe";
    },
    progress() {},
  });
  updates.enabled = true;
  updates.latest = async () => ({ version: "1.1.2", file, automatic: true });
  updates.restart = async () => { restarted = true; };
  await updates.check(true);
  assert.equal(downloaded, true);
  assert.equal(restarted, true);
  assert.match(feed.url, /v1\.1\.2\/$/);
});

test("Windows Restart launches the staged installer helper and quits only after it starts", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), "zoqmi-restart-test-"));
  let scheduled;
  let stopped = false;
  let quit = false;
  const updates = new Updates({
    app: { isPackaged: true, getVersion: () => "1.1.3", quit: () => { quit = true; } },
    ask: async () => false,
    shell: { openExternal() {} },
    busy: () => false,
    beforeRestart: () => { stopped = true; },
    platform: "win32",
    execPath: path.join(folder, "ZOQMI.exe"),
    scheduleWindows: async (args) => { scheduled = args; },
    quit: () => { quit = true; },
  });
  updates.ready = { version: "1.1.4" };
  updates.windowsInstaller = path.join(folder, "ZOQMI-1.1.4-win-x64-Setup.exe");
  try {
    await updates.restart();
    assert.equal(scheduled.installDir, folder);
    assert.equal(scheduled.appExe, path.join(folder, "ZOQMI.exe"));
    assert.equal(scheduled.installer, updates.windowsInstaller);
    assert.equal(stopped, true);
    assert.equal(quit, true);
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
});

test("automatic Windows updates hand off the verified installer on app quit", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), "zoqmi-auto-quit-test-"));
  let handler;
  let prevented = false;
  let scheduled;
  let stopped = false;
  let quit = false;
  const app = {
    isPackaged: true,
    getVersion: () => "1.1.3",
    on: (name, callback) => { if (name === "before-quit") handler = callback; },
  };
  const updates = new Updates({
    app,
    ask: async () => false,
    shell: { openExternal() {} },
    busy: () => false,
    beforeRestart: () => { stopped = true; },
    platform: "win32",
    execPath: path.join(folder, "ZOQMI.exe"),
    scheduleWindows: async (args) => { scheduled = args; },
    quit: () => { quit = true; },
  });
  updates.enabled = true;
  updates.ready = { version: "1.1.4" };
  updates.windowsInstaller = path.join(folder, "ZOQMI-1.1.4-win-x64-Setup.exe");
  try {
    handler({ preventDefault: () => { prevented = true; } });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(prevented, true);
    assert.equal(scheduled.installDir, folder);
    assert.equal(scheduled.installer, updates.windowsInstaller);
    assert.equal(stopped, true);
    assert.equal(quit, true);
    assert.equal(updates.handingOff, true);
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
});


test("automatic update installs as soon as the current task becomes idle", async () => {
  let busy = true;
  let restarted = 0;
  const updates = new Updates({
    app: { isPackaged: true, getVersion: () => "1.1.1" },
    ask: async () => false,
    shell: { openExternal() {} },
    busy: () => busy,
    beforeRestart() {},
    platform: "win32",
    arch: "x64",
    installs: () => true,
    installDelay: 5,
    progress() {},
    offered() {},
  });
  updates.latest = async () => ({ version: "1.1.2", file, automatic: true });
  updates.download = async () => {
    updates.windowsInstaller = "C:\\\\Temp\\\\ZOQMI-1.1.2-win-x64-Setup.exe";
  };
  updates.restart = async () => { restarted++; };
  await updates.check(false);
  assert.equal(updates.ready.version, "1.1.2");
  assert.equal(restarted, 0);
  busy = false;
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(restarted, 1);
  assert.equal(updates.installTimer, null);
});

test("automatic update does not quit the running app if installer handoff fails", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), "zoqmi-update-fail-"));
  let handler;
  let quit = false;
  let prevented = false;
  const updates = new Updates({
    app: {
      isPackaged: true,
      getVersion: () => "1.1.1",
      on: (name, callback) => { if (name === "before-quit") handler = callback; },
    },
    ask: async () => false,
    shell: { openExternal() {} },
    busy: () => false,
    beforeRestart() {},
    platform: "win32",
    execPath: path.join(folder, "ZOQMI.exe"),
    scheduleWindows: async () => { throw Error("helper could not start"); },
    quit: () => { quit = true; },
  });
  updates.enabled = true;
  updates.ready = { version: "1.1.2" };
  updates.windowsInstaller = path.join(folder, "ZOQMI-1.1.2-win-x64-Setup.exe");
  try {
    handler({ preventDefault: () => { prevented = true; } });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(prevented, true);
    assert.equal(quit, false);
    assert.equal(updates.handingOff, false);
    assert.equal(updates.installRequested, false);
    assert.equal(updates.lastError.message, "helper could not start");
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
});

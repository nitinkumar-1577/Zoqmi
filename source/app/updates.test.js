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
      assert.match(url, /ZOQMI-1\\.1\\.2-win-x64-Setup\\.exe$/);
      assert.equal(sha512, manifest.files[0].sha512);
      downloaded = true;
      return "C:\\Temp\\ZOQMI-1.1.2-win-x64-Setup.exe";
    },
    progress() {},
  });
  updates.latest = async () => ({ version: "1.1.2", file, automatic: true });
  updates.restart = async () => { restarted = true; };
  await updates.check(true);
  assert.equal(downloaded, true);
  assert.equal(restarted, true);
  assert.match(feed.url, /v1\.1\.2\/$/);
});

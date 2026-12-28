const assert = require("node:assert/strict");
const test = require("node:test");
const { findUpdate, verifyManifest, Updates } = require("../app/updates.js");

const file = "ZOQMI-1.1.1-win-x64-Setup.exe";
const hash = "A".repeat(86) + "==";
const manifest = {
  version: "1.1.1",
  files: [{ url: file, sha512: hash }],
};
const release = (tag, names, draft = false) => ({
  tag_name: tag,
  draft,
  prerelease: false,
  assets: names.map((name) => ({ name, state: "uploaded" })),
});

test("Windows updater ignores draft ZIP-only releases and selects a complete installer release", () => {
  const result = findUpdate(
    [
      release("v1.1.0", ["ZOQMI-1.1.0-win-x64-Setup.zip"], true),
      release("v1.1.1", [file, "latest.yml"]),
    ],
    "1.1.0",
    "win32",
    "x64",
  );
  assert.deepEqual(result, {
    version: "1.1.1",
    file,
    automatic: true,
  });
});

test("Windows updater never marks a release automatic without latest.yml", () => {
  const result = findUpdate(
    [release("v1.1.2", ["ZOQMI-1.1.2-win-x64-Setup.exe"])],
    "1.1.1",
    "win32",
    "x64",
  );
  assert.equal(result.automatic, false);
});

test("manifest must match the selected version, installer filename and SHA-512", () => {
  const target = { version: "1.1.1", file };
  assert.doesNotThrow(() => verifyManifest(manifest, target));
  assert.throws(
    () => verifyManifest({ ...manifest, version: "1.1.2" }, target),
    /manifest does not match/,
  );
  assert.throws(
    () => verifyManifest({ ...manifest, files: [{ url: file, sha512: "bad" }] }, target),
    /manifest does not match/,
  );
});

test("manual Check now downloads and installs a compatible update without a second confirmation", async () => {
  let downloaded = false;
  let restarted = false;
  let beforeRestart = false;
  const engine = {
    on() {},
    setFeedURL(value) {
      assert.match(value.url, /releases\/download\/v1\.1\.1\/$/);
    },
    async checkForUpdates() {
      return { isUpdateAvailable: true, updateInfo: manifest };
    },
    async downloadUpdate() {
      downloaded = true;
    },
    quitAndInstall(silent, forceRunAfter) {
      assert.equal(silent, false);
      assert.equal(forceRunAfter, true);
      restarted = true;
    },
  };
  const updates = new Updates({
    app: {
      getVersion: () => "1.1.0",
      isPackaged: true,
    },
    ask: async () => {
      throw new Error("Manual update should not require another confirmation.");
    },
    shell: { openExternal: async () => {} },
    busy: () => false,
    beforeRestart: () => {
      beforeRestart = true;
    },
    request: async () => ({
      ok: true,
      json: async () => [release("v1.1.1", [file, "latest.yml"])],
    }),
    platform: "win32",
    arch: "x64",
    installs: () => true,
    engine: () => engine,
  });

  await updates.check(true);
  assert.equal(downloaded, true);
  assert.equal(beforeRestart, true);
  assert.equal(restarted, true);
  assert.equal(updates.ready.version, "1.1.1");
});

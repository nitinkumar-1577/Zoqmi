const fs = require("node:fs");
const path = require("node:path");
const {
  windowsInstallFolder,
  downloadWindowsInstaller,
  scheduleWindowsInstaller,
} = require("./windows-update");
const { translate } = require("./i18n");
const repository = "nitinkumar-1577/Zoqmi";
const github = "https://github.com/" + repository + "/releases";
const catalog =
  "https://api.github.com/repos/" + repository + "/releases?per_page=30";
const day = 24 * 60 * 60 * 1000;
const versionPattern = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
function newer(a, b) {
  const before = b.split(".").map(Number);
  const after = a.split(".").map(Number);
  for (let i = 0; i < 3; i++)
    if (after[i] !== before[i]) return after[i] > before[i];
  return false;
}

// The newest release can target just one OS. Never offer a prerelease,
// downgrade, differently named asset, or a URL supplied by the renderer.
function findUpdate(releases, current, platform, arch) {
  if (!Array.isArray(releases) || !versionPattern.test(current))
    throw Error("Unexpected release data.");
  let best;
  for (const release of releases) {
    if (
      !release ||
      typeof release !== "object" ||
      release.draft ||
      release.prerelease ||
      typeof release.tag_name !== "string" ||
      !release.tag_name.startsWith("v") ||
      !Array.isArray(release.assets)
    )
      continue;
    const version = release.tag_name.slice(1);
    if (
      !versionPattern.test(version) ||
      !newer(version, best?.version ?? current)
    )
      continue;
    const assets = new Set(
      release.assets
        .filter((a) => a?.state === "uploaded" && typeof a.name === "string")
        .map((a) => a.name),
    );
    const target = {
      darwin: ["mac-" + arch + ".zip", "latest-mac.yml"],
      win32: ["win-" + arch + "-Setup.exe", "latest.yml"],
      linux: [
        "linux-" + arch + ".AppImage",
        arch === "x64" ? "latest-linux.yml" : "latest-linux-" + arch + ".yml",
      ],
    }[platform];
    if (!target) continue;
    const prefix = "ZOQMI-" + version + "-";
    const file = prefix + target[0];
    const manual =
      platform === "linux"
        ? prefix + "linux-" + arch + ".tar.gz"
        : platform === "darwin"
          ? prefix + "mac-" + arch + ".dmg"
          : file;
    if (!assets.has(file) && !assets.has(manual)) continue;
    best = {
      version,
      file,
      automatic: assets.has(file) && assets.has(target[1]),
    };
  }
  return best;
}

function verifyManifest(info, target) {
  if (
    info?.version !== target.version ||
    !Array.isArray(info.files) ||
    !info.files.some((f) => f?.url === target.file) ||
    info.files.some(
      (f) =>
        !f ||
        ![target.file, target.file.replace(/\.zip$/, ".dmg")].includes(f.url) ||
        typeof f.sha512 !== "string" ||
        !/^[a-zA-Z0-9+/]{86}==$/.test(f.sha512),
    )
  )
    throw Error("The update manifest does not match the release.");
}

// Can this copy replace itself? Not from a disk image, an unpacked archive or
// a folder ZOQMI can’t write to. Those get a link to the new version.
function installsItself({
  platform = process.platform,
  execPath = process.execPath,
  env = process.env,
  writable = (folder) => {
    try {
      fs.accessSync(folder, fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  },
} = {}) {
  if (platform === "darwin")
    return !execPath.startsWith("/Volumes/") && !execPath.includes("/AppTranslocation/");
  if (platform === "win32")
    return !!windowsInstallFolder({ execPath, writable });
  return !!env.APPIMAGE && writable(path.dirname(env.APPIMAGE));
}

class Updates {
  constructor({
    tr = (text, values) => translate("en", text, values),
    app,
    ask,
    shell,
    busy,
    beforeRestart,
    request = fetch,
    platform = process.platform,
    arch = process.arch,
    progress = () => {},
    offered = () => {},
    installs = installsItself,
    engine = () => require("electron-updater").autoUpdater,
    execPath = process.execPath,
    downloadWindows = downloadWindowsInstaller,
    scheduleWindows = scheduleWindowsInstaller,
    quit = () => app.quit(),
    installDelay = 2000,
  }) {
    Object.assign(this, {
      tr,
      app,
      ask,
      shell,
      busy,
      beforeRestart,
      request,
      platform,
      arch,
      engine,
      progress,
      offered,
      installs,
      execPath,
      downloadWindows,
      scheduleWindows,
      quit,
      installDelay,
    });
    this.windowsInstaller = null;
    this.installTimer = null;
    this.installRequested = false;
    this.downloadController = null;
    this.handingOff = false;
    this.offer = null;
    this.current = app.getVersion();
    this.beforeQuit = (event) => {
      if (
        this.platform !== "win32" ||
        !this.enabled ||
        !this.ready ||
        !this.windowsInstaller ||
        this.handingOff ||
        this.busy()
      )
        return;
      event.preventDefault();
      this.handingOff = true;
      void (async () => {
        try {
          const installDir = windowsInstallFolder({ execPath: this.execPath });
          if (!installDir)
            throw Error("The ZOQMI installation folder is not writable.");
          await this.scheduleWindows({
            installer: this.windowsInstaller,
            installDir,
            appExe: this.execPath,
            pid: process.pid,
          });
          this.beforeRestart();
          this.handingOff = true;
          this.quit();
        } catch (error) {
          // Keep the running app open when the installer handoff fails.
          // A failed helper launch must never look like a successful update.
          this.handingOff = false;
          this.installRequested = false;
          this.lastError = error;
          console.error("[ZOQMI updater]", error);
          this.propose(this.ready);
        }
      })();
    };
    if (typeof app.on === "function")
      app.on("before-quit", this.beforeQuit);
  }
  // Only a saved “on” starts the daily check. Until ZOQMI has said that it
  // asks GitHub, nothing is sent.
  schedule(choice) {
    this.close();
    this.enabled = choice === true && this.app.isPackaged;
    if (this.updater) this.updater.autoInstallOnAppQuit = this.enabled;
    if (!this.enabled) return;
    this.launchTimer = setTimeout(() => this.check(false), 30000);
    this.timer = setInterval(() => this.check(false), day);
    this.launchTimer.unref();
    this.timer.unref();
  }
  // Quitting stops release checks. A staged update remains available.
  close() {
    clearTimeout(this.launchTimer);
    clearInterval(this.timer);
  }
  // Install as soon as the current voice/task session becomes idle. The user
  // never needs to click Check now a second time after a download completes.
  queueInstall() {
    if (!this.ready) return false;
    this.installRequested = true;
    if (this.installTimer) return true;
    const attempt = async () => {
      if (!this.installRequested || this.handingOff) {
        clearInterval(this.installTimer);
        this.installTimer = null;
        return;
      }
      if (this.busy()) return;
      clearInterval(this.installTimer);
      this.installTimer = null;
      try {
        await this.restart();
      } catch (error) {
        this.installRequested = false;
        this.lastError = error;
        console.error("[ZOQMI updater]", error);
        this.propose(this.ready);
      }
    };
    this.installTimer = setInterval(() => void attempt(), this.installDelay);
    this.installTimer.unref?.();
    void attempt();
    return true;
  }
  shouldTell(choice) {
    return typeof choice !== "boolean" && this.app.isPackaged;
  }
  // What the bar can mention when it has nothing else to say.
  propose(update) {
    this.offer = update;
    this.offered();
  }
  later() {
    this.offer = null;
  }
  page(update = this.offer) {
    return this.shell.openExternal(
      github + (update ? "/tag/v" + update.version : ""),
    );
  }
  cancel() {
    if (!this.downloadController || this.downloadController.signal.aborted) return false;
    this.downloadController.abort();
    return true;
  }
  async latest(signal) {
    const response = await this.request(catalog, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Zoqmi-update-check",
      },
      redirect: "error",
      signal: signal || AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error("GitHub Releases returned HTTP " + response.status + ".");
    return findUpdate(
      await response.json(),
      this.current,
      this.platform,
      this.arch,
    );
  }
  async confirm(title, text, action) {
    const accepted = await this.ask({
      title,
      text,
      action: action && this.tr(action),
    });
    return !!action && accepted === true;
  }
  // A daily check is quiet: it downloads the update and leaves an offer.
  // Someone who asks while that runs joins it instead of starting another.
  async check(manual = true) {
    if (this.checking) {
      if (!manual || !this.quiet) return;
      this.quiet = false;
      if (!this.getting) return this.progress(this.tr("Checking for updates…"));
      this.report(0);
      if (this.percent) this.report(this.percent);
      return;
    }
    this.checking = true;
    this.quiet = !manual;
    if (this.platform === "win32") this.downloadController = new AbortController();
    if (manual) this.progress(this.tr("Checking for updates…"));
    try {
      const update = this.ready || (await this.latest(this.downloadController?.signal));
      if (this.downloadController?.signal.aborted) return;
      if (this.quiet) {
        if (!update || !this.enabled) return;
        if (!this.ready) {
          if (!update.automatic || !this.installs())
            return this.propose(update);
          await this.download(update);
          if (this.quiet && !this.enabled) return;
          this.ready = update;
        }
        if (this.quiet) {
          this.propose(update);
          this.queueInstall();
          return;
        }
      }
      this.offer = null;
      if (!update) {
        await this.confirm(
          this.tr("ZOQMI is up to date"),
          this.tr("You’re running {version}. No newer compatible download is available.", { version: this.current }),
        );
        return;
      }
      // A manual Check now is the user's instruction to update.
      const canInstall = this.app.isPackaged && update.automatic &&
        this.installs() && (this.platform !== "linux" || !!process.env.APPIMAGE);
      if (!canInstall) {
        if (await this.confirm(
          this.tr("ZOQMI {version} is available", { version: update.version }),
          this.tr("This installation cannot update itself. Open the release page to get the compatible installer."),
          "View release",
        )) await this.page(update);
        return;
      }
      if (!this.ready) {
        this.progress(this.tr("Downloading ZOQMI {version}…", { version: update.version }));
        await this.download(update);
        this.ready = update;
      }
      if (this.busy()) {
        this.propose(update);
        this.queueInstall();
        return;
      }
      await this.restart();
    } catch (error) {
      console.error("[ZOQMI updater]", error);
      if (!this.downloadController?.signal.aborted && error?.name !== "AbortError" && !/aborted/i.test(String(error?.message || "")) && !this.quiet) await this.failure(error);
    } finally {
      this.checking = false;
      this.getting = null;
      this.downloadController = null;
      this.progress("");
    }
  }
  // Only a press on Restart gets here. The offer may be older than the task.
  async restart() {
    if (!this.ready) return;
    if (this.busy()) {
      this.queueInstall();
      return;
    }
    this.quiet = false;
    this.installRequested = false;
    if (this.platform === "win32") {
      const installDir = windowsInstallFolder({ execPath: this.execPath });
      if (!installDir || !this.windowsInstaller)
        throw Error("The verified installer or writable installation folder is missing.");
      await this.scheduleWindows({
        installer: this.windowsInstaller,
        installDir,
        appExe: this.execPath,
        pid: process.pid,
      });
      this.beforeRestart();
      this.handingOff = true;
      this.quit();
      return;
    }
    this.beforeRestart();
    this.updater.quitAndInstall(false, true);
  }
  async failure(error) {
    const reason = String(error?.message || error || "Unknown update error")
      .replace(/[\\r\\n]+/g, " ")
      .slice(0, 360);
    const details = this.tr("Details: {reason}", { reason });
    if (await this.confirm(
      this.tr("Couldn’t complete the update"),
      this.tr("Check your connection or try again.") + "\n\n" + details,
      "View releases",
    )) await this.page(null);
  }
  report(percent) {
    this.percent = percent;
    const text = this.tr("Getting ZOQMI {version}", {
      version: this.getting,
    });
    if (this.quiet) this.progress(text);
    else this.progress(text, percent);
  }
  async download(update) {
    if (!this.updater) {
      const engine = (this.updater = this.engine());
      engine.autoDownload = false;
      engine.autoInstallOnAppQuit = !!this.enabled;
      engine.allowDowngrade = false;
      engine.allowPrerelease = false;
      engine.disableDifferentialDownload = true;
      engine.on("download-progress", (info) => {
        const percent = info?.percent;
        if (typeof percent !== "number" || !Number.isFinite(percent)) return;
        this.report(Math.max(0, Math.min(100, Math.round(percent))));
      });
      // Squirrel can still reject the signature after quitAndInstall is called.
      engine.on("error", (error) => {
        if (!this.ready) return;
        this.ready = null;
        this.windowsInstaller = null;
        if (this.offer) this.propose(null);
        this.lastError = error;
        if (!this.quiet) this.failure(error).catch(() => {});
      });
    }
    const engine = this.updater;
    engine.setFeedURL({
      provider: "generic",
      url: github + "/download/v" + update.version + "/",
      useMultipleRangeRequest: false,
    });
    const check = await engine.checkForUpdates();
    if (!check?.isUpdateAvailable) throw Error("Update unavailable");
    verifyManifest(check.updateInfo, update);
    this.getting = update.version;
    this.report(0);
    if (this.platform === "win32") {
      const file = check.updateInfo.files.find((entry) => entry?.url === update.file);
      if (!file?.sha512)
        throw Error("The release manifest has no SHA-512 for the Windows installer.");
      this.windowsInstaller = await this.downloadWindows({
        request: this.request,
        url: github + "/download/v" + update.version + "/" + update.file,
        sha512: file.sha512,
        version: update.version,
        progress: (percent) => this.report(percent),
        signal: this.downloadController?.signal,
      });
    } else {
      await engine.downloadUpdate();
    }
    this.progress("");
  }
}
module.exports = { findUpdate, installsItself, verifyManifest, Updates };

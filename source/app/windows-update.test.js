const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const {
  windowsInstallFolder,
  downloadWindowsInstaller,
  installerScript,
  scheduleWindowsInstaller,
} = require("./windows-update");

test("recognizes a writable Windows app folder for both installed and portable copies", () => {
  assert.equal(
    windowsInstallFolder({ execPath: "C:\\Apps\\ZOQMI\\ZOQMI.exe", writable: () => true }),
    "C:\\Apps\\ZOQMI",
  );
  assert.equal(
    windowsInstallFolder({ execPath: "C:\\Apps\\ZOQMI\\ZOQMI.exe", writable: () => false }),
    null,
  );
});

test("downloads the Windows installer only when its SHA-512 matches", async () => {
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), "zoqmi-updater-test-"));
  const bytes = Buffer.from("verified test installer");
  const sha512 = crypto.createHash("sha512").update(bytes).digest("base64");
  const url = "https://github.com/nitinkumar-1577/Zoqmi/releases/download/v1.1.4/ZOQMI-1.1.4-win-x64-Setup.exe";
  const request = async () => new Response(bytes, {
    status: 200,
    headers: { "content-length": String(bytes.length) },
  });
  try {
    const file = await downloadWindowsInstaller({
      request, url, sha512, version: "1.1.4", tempDir: folder,
    });
    assert.deepEqual(await fs.promises.readFile(file), bytes);
    await assert.rejects(
      downloadWindowsInstaller({
        request, url, sha512: "A".repeat(86) + "==", version: "1.1.4", tempDir: folder,
      }),
      /SHA-512 verification/,
    );
    assert.equal(fs.existsSync(file + ".part"), false);
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
});

test("PowerShell helper waits for ZOQMI, installs into the same folder and relaunches it", () => {
  const script = installerScript({
    installer: "C:\\Temp\\setup.exe",
    installDir: "C:\\Users\\Test User\\Apps\\ZOQMI",
    appExe: "C:\\Users\\Test User\\Apps\\ZOQMI\\ZOQMI.exe",
    pid: 1234,
  });
  assert.match(script, /Get-Process -Id/);
  assert.doesNotMatch(script, /Get-Process -Name 'ZOQMI'/);
  assert.match(script, /Installer exit code/);
  assert.match(script, /-Wait -PassThru/);
  assert.match(script, /\$dirArg = '\/D=' \+ \[string\]\$cfg\.installDir/);
  assert.doesNotMatch(script, /\/D="/);
  assert.match(script, /if \(\$installed\)/);
  assert.match(script, /\/S/);
  assert.match(script, /\/D=/);
  assert.match(script, /Start-Process -FilePath \(\[string\]\$cfg\.appExe\)/);
});

test("schedules the detached Windows installer helper before the app quits", async () => {
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), "zoqmi-updater-script-"));
  const child = new EventEmitter();
  child.unref = () => {};
  let command;
  try {
    const scriptPath = await scheduleWindowsInstaller({
      installer: "C:\\Temp\\setup.exe",
      installDir: "C:\\Apps\\ZOQMI",
      appExe: "C:\\Apps\\ZOQMI\\ZOQMI.exe",
      pid: 1234,
      tempDir: folder,
      spawnProcess: (exe, args, options) => {
        command = { exe, args, options };
        queueMicrotask(() => child.emit("spawn"));
        return child;
      },
    });
    assert.equal(fs.existsSync(scriptPath), true);
    assert.equal(command.exe, "powershell.exe");
    assert.equal(command.options.detached, true);
    assert.equal(command.options.stdio, "ignore");
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
});

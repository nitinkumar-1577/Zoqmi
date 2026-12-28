const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");

const maxInstallerBytes = 350 * 1024 * 1024;
const trustedHosts = new Set([
  "github.com",
  "release-assets.githubusercontent.com",
  "objects.githubusercontent.com",
]);

function windowsInstallFolder({
  execPath = process.execPath,
  writable = (folder) => {
    try {
      fs.accessSync(folder, fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  },
} = {}) {
  if (typeof execPath !== "string" || !execPath) return null;
  const folder = path.win32.dirname(execPath);
  return writable(folder) ? folder : null;
}

async function downloadWindowsInstaller({
  request = fetch,
  url,
  sha512,
  version,
  tempDir = os.tmpdir(),
  progress = () => {},
  signal,
}) {
  if (
    typeof url !== "string" ||
    typeof version !== "string" ||
    !/^\d+\.\d+\.\d+$/.test(version) ||
    url !== "https://github.com/nitinkumar-1577/Zoqmi/releases/download/v" + version + "/ZOQMI-" + version + "-win-x64-Setup.exe" ||
    typeof sha512 !== "string" ||
    !/^[A-Za-z0-9+/]{86}==$/.test(sha512)
  ) {
    throw Error("The Windows update details are invalid.");
  }
  const response = await request(url, {
    headers: {
      Accept: "application/octet-stream",
      "User-Agent": "ZOQMI-Windows-Updater",
    },
    redirect: "follow",
    signal: signal || AbortSignal.timeout(10 * 60 * 1000),
  });
  if (!response.ok || !response.body)
    throw Error("GitHub could not provide the Windows installer.");
  const finalUrl = new URL(response.url || url);
  if (finalUrl.protocol !== "https:" || !trustedHosts.has(finalUrl.hostname))
    throw Error("The installer download left GitHub's trusted hosts.");

  const folder = path.join(tempDir, "ZOQMI-updates");
  await fs.promises.mkdir(folder, { recursive: true });
  const destination = path.join(folder, "ZOQMI-" + version + "-win-x64-Setup.exe");
  const partial = destination + ".part";
  const handle = await fs.promises.open(partial, "w", 0o600);
  const hash = crypto.createHash("sha512");
  const declared = Number(response.headers?.get?.("content-length")) || 0;
  let received = 0;
  try {
    for await (const chunk of response.body) {
      const bytes = Buffer.from(chunk);
      received += bytes.length;
      if (received > maxInstallerBytes)
        throw Error("The Windows installer is larger than the allowed download size.");
      hash.update(bytes);
      await handle.writeFile(bytes);
      if (declared > 0)
        progress(Math.max(0, Math.min(100, Math.round((received / declared) * 100))));
    }
    await handle.close();
    if (hash.digest("base64") !== sha512)
      throw Error("The downloaded installer failed SHA-512 verification.");
    await fs.promises.rm(destination, { force: true });
    await fs.promises.rename(partial, destination);
    return destination;
  } catch (error) {
    await handle.close().catch(() => {});
    await fs.promises.rm(partial, { force: true }).catch(() => {});
    throw error;
  }
}

function installerScript({ installer, installDir, appExe, pid }) {
  const payload = Buffer.from(
    JSON.stringify({ installer, installDir, appExe, pid }),
    "utf8",
  ).toString("base64");
  return [
    "$ErrorActionPreference = 'Stop'",
    "$log = Join-Path $env:TEMP 'ZOQMI-update-debug.log'",
    "$errorLog = Join-Path $env:TEMP 'ZOQMI-update-error.log'",
    "$cfg = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + payload + "')) | ConvertFrom-Json",
    "$installed = $false",
    "('Updater started. PID=' + $cfg.pid + '; installer=' + $cfg.installer + '; folder=' + $cfg.installDir) | Out-File -LiteralPath $log -Encoding utf8",
    "try {",
    "  if (!(Test-Path -LiteralPath ([string]$cfg.installer) -PathType Leaf)) { throw 'The verified installer file is missing.' }",
    "  if ([int]$cfg.pid -gt 0) { while (Get-Process -Id ([int]$cfg.pid) -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 400 } }",
    "  'App process exited; starting the in-place installer.' | Add-Content -LiteralPath $log",
    "  $dirArg = '/D=\"' + [string]$cfg.installDir + '\"'",
    "  $installerProcess = Start-Process -FilePath ([string]$cfg.installer) -ArgumentList ('/S ' + $dirArg) -Wait -PassThru",
    "  ('Installer exit code: ' + $installerProcess.ExitCode) | Add-Content -LiteralPath $log",
    "  if ($installerProcess.ExitCode -ne 0) { throw ('The installer returned exit code ' + $installerProcess.ExitCode) }",
    "  if (!(Test-Path -LiteralPath ([string]$cfg.appExe) -PathType Leaf)) { throw 'The updated ZOQMI executable was not found after installation.' }",
    "  $installed = $true",
    "  ('Installed executable version: ' + (Get-Item -LiteralPath ([string]$cfg.appExe)).VersionInfo.ProductVersion) | Add-Content -LiteralPath $log",
    "} catch {",
    "  $_ | Out-File -LiteralPath $errorLog -Append -Encoding utf8",
    "  $_.Exception.Message | Add-Content -LiteralPath $log",
    "} finally {",
    "  try {",
    "    if (Test-Path -LiteralPath ([string]$cfg.appExe -PathType Leaf)) { Start-Process -FilePath ([string]$cfg.appExe) }",
    "    else { throw 'ZOQMI could not be restarted because its executable is missing.' }",
    "  } catch {",
    "    $_ | Out-File -LiteralPath $errorLog -Append -Encoding utf8",
    "    $_.Exception.Message | Add-Content -LiteralPath $log",
    "  }",
    "  if ($installed) { Remove-Item -LiteralPath ([string]$cfg.installer) -Force -ErrorAction SilentlyContinue }",
    "  'Updater finished.' | Add-Content -LiteralPath $log",
    "  Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue",
    "}",
    "",
  ].join("\r\n");
}

async function scheduleWindowsInstaller({
  installer,
  installDir,
  appExe,
  pid = process.pid,
  tempDir = os.tmpdir(),
  spawnProcess = spawn,
}) {
  if (
    typeof installer !== "string" ||
    typeof installDir !== "string" ||
    typeof appExe !== "string" ||
    !Number.isInteger(pid) ||
    pid < 0
  ) {
    throw Error("The Windows installer could not be started safely.");
  }
  const scriptPath = path.join(tempDir, "ZOQMI-update-" + pid + ".ps1");
  await fs.promises.writeFile(
    scriptPath,
    installerScript({ installer, installDir, appExe, pid }),
    { encoding: "utf8", mode: 0o600, flag: "w" },
  );
  const child = spawnProcess(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
    { detached: true, stdio: "ignore", windowsHide: true },
  );
  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  child.unref();
  return scriptPath;
}

module.exports = {
  windowsInstallFolder,
  downloadWindowsInstaller,
  installerScript,
  scheduleWindowsInstaller,
};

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
    signal: AbortSignal.timeout(10 * 60 * 1000),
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
    "$cfg = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + payload + "')) | ConvertFrom-Json",
    "('Updater started. PID=' + $cfg.pid + '; installer=' + $cfg.installer + '; folder=' + $cfg.installDir) | Out-File -LiteralPath $log -Encoding utf8",
    "try {",
    "  if ([int]$cfg.pid -gt 0) { while (Get-Process -Id ([int]$cfg.pid) -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 500 } }",
    "  'App process exited; launching installer.' | Add-Content -LiteralPath $log",
    "  $dirArg = '/D=' + [string]$cfg.installDir",
    "  $deadline = (Get-Date).AddMinutes(3)",
    "  $installerProcess = Start-Process -FilePath ([string]$cfg.installer) -ArgumentList @('/S', $dirArg) -PassThru",
    "  while ($true) {",
    "    $installerProcess.Refresh()",
    "    Get-Process -Name 'ZOQMI' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue",
    "    if ($installerProcess.HasExited) { break }",
    "    if ((Get-Date) -gt $deadline) { throw 'The silent ZOQMI installer did not finish in time.' }",
    "    Start-Sleep -Milliseconds 500",
    "  }",
    "  ('Silent installer exit code: ' + $installerProcess.ExitCode) | Add-Content -LiteralPath $log",
    "  if ($installerProcess.ExitCode -ne 0) {",
    "    'Retrying with the visible installer.' | Add-Content -LiteralPath $log",
    "    $installerProcess = Start-Process -FilePath ([string]$cfg.installer) -ArgumentList @($dirArg) -PassThru",
    "    $deadline = (Get-Date).AddMinutes(5)",
    "    while ($true) {",
    "      $installerProcess.Refresh()",
    "      Get-Process -Name 'ZOQMI' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue",
    "      if ($installerProcess.HasExited) { break }",
    "      if ((Get-Date) -gt $deadline) { throw 'The visible ZOQMI installer did not finish in time.' }",
    "      Start-Sleep -Milliseconds 500",
    "    }",
    "  }",
    "} catch {",
    "  $_ | Out-File -LiteralPath (Join-Path $env:TEMP 'ZOQMI-update-error.log') -Append -Encoding utf8",
    "  $_.Exception.Message | Add-Content -LiteralPath $log",
    "} finally {",
    "  Get-Process -Name 'ZOQMI' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue",
    "  if (Test-Path -LiteralPath ([string]$cfg.appExe)) { Start-Process -FilePath ([string]$cfg.appExe) }",
    "  Remove-Item -LiteralPath ([string]$cfg.installer) -Force -ErrorAction SilentlyContinue",
    "  Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue",
    "  'Updater finished.' | Add-Content -LiteralPath $log",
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

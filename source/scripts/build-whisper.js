// Build the pinned local speech server and fetch its exact model for Windows releases.
// Adapted from the MIT-licensed OpenSky build approach; see packaging/servers/NOTICE.md.
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const project = path.join(__dirname, "..");
const output = path.join(project, "vendor", "whisper", "win-x64");
const source = {
  url: "https://github.com/ggml-org/whisper.cpp",
  commit: "96ec4d9823e9d0211944172da35f9f29134af990",
};
const model = {
  url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin",
  file: "ggml-base-q5_1.bin",
  sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",
};

function digest(data) {
  return createHash("sha256").update(data).digest("hex");
}
function run(program, args, cwd) {
  const result = spawnSync(program, args, { cwd, stdio: "inherit", windowsHide: true });
  if (result.error) {
    if (result.error.code === "ENOENT")
      throw Error(program + " is required. Install Git, CMake and Visual Studio C++ Build Tools.");
    throw result.error;
  }
  if (result.signal) throw Error(program + " stopped by " + result.signal + ".");
  if (result.status !== 0) throw Error(program + " exited with " + result.status + ".");
}
async function downloadModel() {
  const file = path.join(output, model.file);
  if (fs.existsSync(file) && digest(fs.readFileSync(file)) === model.sha256) return;
  console.log("Downloading pinned Whisper model...");
  const response = await fetch(model.url, { redirect: "follow", signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw Error("Whisper model download returned HTTP " + response.status + ".");
  const data = Buffer.from(await response.arrayBuffer());
  if (digest(data) !== model.sha256) throw Error("Whisper model SHA-256 verification failed.");
  fs.writeFileSync(file, data);
}
function buildOne(checkout, work, name, flags) {
  const build = path.join(work, name);
  const recipe = path.join(project, "packaging", "servers");
  const options = [
    "-A", "x64",
    "-DCMAKE_BUILD_TYPE=Release",
    "-DBUILD_SHARED_LIBS=OFF",
    "-DGGML_NATIVE=OFF",
    "-DGGML_OPENMP=OFF",
    "-DGGML_CCACHE=OFF",
    "-DCMAKE_POLICY_DEFAULT_CMP0091=NEW",
    "-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded",
    "-DOPENSKY_TARGET=whisper-server",
    "-DCMAKE_PROJECT_INCLUDE=" + path.join(recipe, "parent.cmake"),
    "-DWHISPER_BUILD_IS_DEV=OFF",
    "-DWHISPER_BUILD_TESTS=OFF",
    ...flags,
  ];
  run("cmake", ["-S", checkout, "-B", build, ...options], project);
  run("cmake", ["--build", build, "--config", "Release", "--target", "whisper-server", "--parallel", String(os.availableParallelism())], project);
  const exe = path.join(build, "bin", "Release", "whisper-server.exe");
  const fallback = path.join(build, "bin", "whisper-server.exe");
  const built = fs.existsSync(exe) ? exe : fallback;
  if (!fs.existsSync(built)) throw Error("CMake did not produce whisper-server.exe.");
  fs.copyFileSync(built, path.join(output, name + ".exe"));
}
async function main() {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw Error("The release speech builder currently targets Windows x64.");
  fs.mkdirSync(output, { recursive: true });
  await downloadModel();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "zoqmi-whisper-"));
  try {
    const checkout = path.join(work, "source");
    fs.mkdirSync(checkout);
    run("git", ["init", "-q"], checkout);
    run("git", ["fetch", "-q", "--depth", "1", source.url, source.commit], checkout);
    run("git", ["checkout", "-q", "FETCH_HEAD"], checkout);
    run("git", ["apply", "--index", path.join(project, "packaging", "servers", "whisper-first-window.patch")], checkout);
    buildOne(checkout, work, "whisper-server", ["-DGGML_AVX2=ON"]);
    buildOne(checkout, work, "whisper-server-compat", [
      "-DGGML_AVX=OFF", "-DGGML_AVX2=OFF", "-DGGML_BMI2=OFF", "-DGGML_FMA=OFF", "-DGGML_F16C=OFF",
    ]);
    fs.copyFileSync(path.join(checkout, "LICENSE"), path.join(output, "LICENSE"));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log("Whisper server, compatibility build, model and license are ready in " + output);
}
main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});

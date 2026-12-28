// Build the pinned local model server. The multi-gigabyte model is downloaded
// once, with checksum verification, only when someone chooses "On this PC".
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const project = path.join(__dirname, "..");
const output = path.join(project, "vendor", "llama", "win-x64");
const source = {
  url: "https://github.com/ggml-org/llama.cpp",
  commit: "7b923e60af99239b876f33c192b736623ab573cf",
};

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
async function main() {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw Error("The local model server builder currently targets Windows x64.");
  fs.mkdirSync(output, { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "zoqmi-llama-"));
  try {
    const checkout = path.join(work, "source");
    const build = path.join(work, "build");
    fs.mkdirSync(checkout);
    run("git", ["init", "-q"], checkout);
    run("git", ["fetch", "-q", "--depth", "1", source.url, source.commit], checkout);
    run("git", ["checkout", "-q", "FETCH_HEAD"], checkout);
    const recipe = path.join(project, "packaging", "servers");
    const flags = [
      "-A", "x64",
      "-DCMAKE_BUILD_TYPE=Release",
      "-DBUILD_SHARED_LIBS=OFF",
      "-DGGML_NATIVE=OFF",
      "-DGGML_OPENMP=OFF",
      "-DGGML_CCACHE=OFF",
      "-DCMAKE_POLICY_DEFAULT_CMP0091=NEW",
      "-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded",
      "-DOPENSKY_TARGET=llama-server",
      "-DCMAKE_PROJECT_INCLUDE=" + path.join(recipe, "parent.cmake"),
      "-DLLAMA_BUILD_IS_DEV=OFF",
      "-DLLAMA_BUILD_TESTS=OFF",
      "-DLLAMA_BUILD_EXAMPLES=OFF",
      "-DLLAMA_BUILD_APP=OFF",
      "-DLLAMA_BUILD_UI=OFF",
      "-DLLAMA_USE_PREBUILT_UI=OFF",
      "-DLLAMA_TOOLS_INSTALL=OFF",
      "-DLLAMA_OPENSSL=OFF",
      "-DLLAMA_SUBPROCESS=OFF",
      "-DLLAMA_BUILD_TOOLS=ON",
      "-DLLAMA_BUILD_SERVER=ON",
      "-DGGML_AVX2=ON",
    ];
    run("cmake", ["-S", checkout, "-B", build, ...flags], project);
    run("cmake", ["--build", build, "--config", "Release", "--target", "llama-server", "--parallel", String(os.availableParallelism())], project);
    const candidates = [
      path.join(build, "bin", "Release", "llama-server.exe"),
      path.join(build, "bin", "llama-server.exe"),
    ];
    const binary = candidates.find((file) => fs.existsSync(file));
    if (!binary) throw Error("CMake did not produce llama-server.exe.");
    fs.copyFileSync(binary, path.join(output, "llama-server.exe"));
    fs.copyFileSync(path.join(checkout, "LICENSE"), path.join(output, "LICENSE"));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  console.log("Pinned local model server is ready in " + output);
}
main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});

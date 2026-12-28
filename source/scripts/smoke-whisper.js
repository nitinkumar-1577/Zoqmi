const assert = require("node:assert/strict");
const path = require("node:path");
const { WhisperServer } = require("../app/whisper");

async function main() {
  const folder = path.resolve(
    process.argv[2] || path.join(__dirname, "../vendor/whisper/win-x64"),
  );
  const server = new WhisperServer(folder);
  assert.equal(server.available(), true, "Missing Whisper server, model or license in " + folder);
  try {
    const url = await server.start();
    const response = await fetch(url + "/health", {
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, "ok");
    console.log("Whisper server started, loaded its model and passed the local health/warm-up check.");
  } finally {
    server.close();
  }
}
main().catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});

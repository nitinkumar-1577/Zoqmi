const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { startMcpBridge } = require("../app/mcp-bridge.js");

test("MCP bridge authenticates clients and routes commands through ZOQMI callbacks", async (t) => {
  const userDataPath = fs.mkdtempSync(path.join(os.tmpdir(), "zoqmi-mcp-test-"));
  const calls = [];
  let resolveRun;
  let stopCalls = 0;
  const bridge = await startMcpBridge({
    userDataPath,
    run: (command) => {
      calls.push(command);
      return new Promise((resolve) => { resolveRun = resolve; });
    },
    stop: () => { stopCalls += 1; },
    getState: () => ({ busy: false, voice: false, reviewing: false }),
  });

  let client;
  t.after(async () => {
    try { await client?.close(); } catch {}
    await bridge.close();
    fs.rmSync(userDataPath, { recursive: true, force: true });
  });

  const connection = JSON.parse(fs.readFileSync(bridge.connectionPath, "utf8"));
  assert.equal(connection.endpoint, bridge.endpoint);
  assert.match(connection.token, /^[a-f0-9]{64}$/);

  const unauthorized = await fetch(bridge.endpoint, {
    method: "POST",
    headers: {
      authorization: "Bearer invalid",
      "content-type": "application/json",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
  });
  assert.equal(unauthorized.status, 401);

  const { Client } = await import("@modelcontextprotocol/client");
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  const transport = new StreamableHTTPClientTransport(new URL(bridge.endpoint), {
    requestInit: { headers: { Authorization: "Bearer " + connection.token } },
  });
  client = new Client({ name: "zoqmi-mcp-test", version: "1.0.0" }, { capabilities: {} });
  await client.connect(transport);

  const tools = await client.listTools();
  assert.deepEqual(
    tools.tools.map((tool) => tool.name).sort(),
    ["zoqmi_send_command", "zoqmi_status", "zoqmi_stop"].sort(),
  );

  const status = await client.callTool({ name: "zoqmi_status", arguments: {} });
  assert.equal(JSON.parse(status.content[0].text).busy, false);

  const submitted = await client.callTool({
    name: "zoqmi_send_command",
    arguments: { command: "Open Notepad" },
  });
  assert.match(submitted.content[0].text, /Command submitted/);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.deepEqual(calls, ["Open Notepad"]);
  assert.equal(typeof resolveRun, "function");

  const blocked = await client.callTool({
    name: "zoqmi_send_command",
    arguments: { command: "Open Calculator" },
  });
  assert.equal(blocked.isError, true);

  await client.callTool({ name: "zoqmi_stop", arguments: {} });
  assert.equal(stopCalls, 1);
  resolveRun();
});

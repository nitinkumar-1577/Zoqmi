const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MAX_BODY = 64 * 1024;
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 60;
const MAX_SESSIONS = 8;

function sendError(res, status, message) {
  if (res.headersSent) return res.destroy();
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify({ error: message }));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Request body too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!size) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function authorized(header, token) {
  const value = typeof header === "string" && header.startsWith("Bearer ")
    ? header.slice(7)
    : "";
  const a = Buffer.from(value);
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function startMcpBridge({ userDataPath, run, stop, getState }) {
  // Optional dependency loading keeps ZOQMI usable if an MCP package is missing.
  const [{ McpServer }, { NodeStreamableHTTPServerTransport }, zod] =
    await Promise.all([
      import("@modelcontextprotocol/server"),
      import("@modelcontextprotocol/node"),
      import("zod"),
    ]);
  const z = zod.z;
  const sessions = new Map();
  const requestTimes = [];
  let commandPending = false;
  let pendingCommand = null;
  const connectionPath = path.join(userDataPath, "mcp-connection.json");
  fs.mkdirSync(userDataPath, { recursive: true });
  let token;
  try {
    const previous = JSON.parse(fs.readFileSync(connectionPath, "utf8"));
    if (typeof previous.token === "string" && /^[a-f0-9]{64}$/.test(previous.token)) token = previous.token;
  } catch { /* First launch or unreadable old config: create a fresh token. */ }
  if (!token) token = crypto.randomBytes(32).toString("hex");
  const instructions =
    "ZOQMI controls the local desktop through its existing safety and approval system. " +
    "Use zoqmi_status first. Send one concise, user-authorized task at a time. " +
    "Consequential actions may require approval in the ZOQMI window. Never bypass approvals.";

  function makeServer() {
    const server = new McpServer(
      { name: "zoqmi-desktop", version: "1.0.0" },
      { instructions },
    );
    server.registerTool(
      "zoqmi_status",
      {
        description: "Check whether ZOQMI is idle, busy, listening, or waiting for approval. Does not expose screen contents.",
        inputSchema: z.object({}),
      },
      async () => ({
        content: [{ type: "text", text: JSON.stringify({ ...getState(), pending: commandPending }) }],
      }),
    );
    server.registerTool(
      "zoqmi_send_command",
      {
        description: "Submit one natural-language desktop task to ZOQMI. Its normal AI and safety checks remain active; the person may need to approve actions in the ZOQMI window.",
        inputSchema: z.object({ command: z.string().trim().min(1).max(1000) }),
      },
      async ({ command }) => {
        const state = getState();
        if (state.busy || state.voice || state.reviewing || commandPending) {
          return {
            isError: true,
            content: [{ type: "text", text: "ZOQMI is busy, listening, or waiting for approval. Check status and retry when ready." }],
          };
        }
        commandPending = true;
        pendingCommand = setImmediate(async () => {
          pendingCommand = null;
          try {
            await run(command);
          } catch (error) {
            console.error("ZOQMI MCP command failed:", error);
          } finally {
            commandPending = false;
          }
        });
        return {
          content: [{
            type: "text",
            text: "Command submitted. Watch the ZOQMI window for progress or an approval request. Check status before sending another command.",
          }],
        };
      },
    );
    server.registerTool(
      "zoqmi_stop",
      {
        description: "Stop the current ZOQMI desktop task or voice session.",
        inputSchema: z.object({}),
      },
      async () => {
        if (pendingCommand) {
          clearImmediate(pendingCommand);
          pendingCommand = null;
          commandPending = false;
        }
        stop();
        return { content: [{ type: "text", text: "Stop requested in ZOQMI." }] };
      },
    );
    return server;
  }

  const httpServer = http.createServer(async (req, res) => {
    const address = httpServer.address();
    const port = address && typeof address === "object" ? address.port : 0;
    const host = String(req.headers.host || "").toLowerCase();
    if (host !== "127.0.0.1:" + port && host !== "localhost:" + port) {
      return sendError(res, 403, "Invalid Host header.");
    }
    if (req.headers.origin) {
      let origin;
      try { origin = new URL(req.headers.origin); } catch {
        return sendError(res, 403, "Invalid Origin.");
      }
      if (!["http:", "https:"].includes(origin.protocol) ||
          !["127.0.0.1", "localhost"].includes(origin.hostname) ||
          origin.port !== String(port)) {
        return sendError(res, 403, "Origin not allowed.");
      }
    }
    if (!authorized(req.headers.authorization, token)) {
      return sendError(res, 401, "Valid ZOQMI bearer token required.");
    }
    const now = Date.now();
    while (requestTimes.length && now - requestTimes[0] > WINDOW_MS) requestTimes.shift();
    if (requestTimes.length >= MAX_REQUESTS) return sendError(res, 429, "Rate limit exceeded.");
    requestTimes.push(now);

    const url = new URL(req.url || "/", "http://127.0.0.1:" + port);
    if (url.pathname !== "/mcp") return sendError(res, 404, "Not found.");
    if (!["GET", "POST", "DELETE"].includes(req.method || "")) {
      res.setHeader("allow", "GET, POST, DELETE");
      return sendError(res, 405, "Method not allowed.");
    }

    try {
      const id = req.headers["mcp-session-id"];
      const entry = id ? sessions.get(String(id)) : null;
      let body;
      if (req.method === "POST") body = await readBody(req);

      if (entry) {
        await entry.transport.handleRequest(req, res, body);
        return;
      }
      if (id) return sendError(res, 404, "MCP session not found.");
      if (req.method === "DELETE" || (req.method === "POST" && !body)) {
        return sendError(res, 400, "Invalid stateless MCP request.");
      }

      // Preserve stateful sessions for older protocol versions. The current
      // 2026-07-28 protocol supports stateless requests, so each request gets
      // a fresh server instance.
      const legacyInitialize =
        req.method === "POST" &&
        body?.method === "initialize" &&
        body?.params?.protocolVersion !== "2026-07-28";
      if (legacyInitialize && sessions.size >= MAX_SESSIONS) {
        return sendError(res, 503, "ZOQMI has reached its MCP session limit.");
      }
      const server = makeServer();
      let transport;
      if (legacyInitialize) {
        transport = new NodeStreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
          onsessioninitialized: (sessionId) => sessions.set(sessionId, {
            server, transport, lastActive: Date.now(),
          }),
          onsessionclosed: (sessionId) => sessions.delete(sessionId),
        });
        transport.onclose = () => {
          if (transport.sessionId) sessions.delete(transport.sessionId);
        };
      } else {
        transport = new NodeStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
        });
      }
      await server.connect(transport);
      try {
        await transport.handleRequest(req, res, body);
      } finally {
        if (!legacyInitialize) {
          await transport.close().catch(() => {});
          await server.close().catch(() => {});
        }
      }
    } catch (error) {
      console.error("ZOQMI MCP bridge request failed:", error);
      sendError(res, error.status || 500, error.status ? error.message : "MCP request failed.");
    }
  });

  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(47821, "127.0.0.1", () => {
      httpServer.removeListener("error", reject);
      resolve();
    });
  });

  const address = httpServer.address();
  const port = address && typeof address === "object" ? address.port : 0;
  fs.mkdirSync(userDataPath, { recursive: true });
  try {
    fs.writeFileSync(connectionPath, JSON.stringify({
      endpoint: "http://127.0.0.1:" + port + "/mcp",
      token,
      transport: "streamable-http",
      note: "Keep private: this file grants local AI agents access to the ZOQMI desktop command bridge.",
    }, null, 2), { mode: 0o600 });
    try { fs.chmodSync(connectionPath, 0o600); } catch { /* Windows ACLs apply. */ }
  } catch (error) {
    await new Promise((resolve) => httpServer.close(resolve));
    throw error;
  }

  let closing = false;
  return {
    endpoint: "http://127.0.0.1:" + port + "/mcp",
    connectionPath,
    async close() {
      if (closing) return;
      closing = true;
      for (const entry of sessions.values()) {
        try { await entry.transport.close(); } catch { /* Continue shutdown. */ }
        try { await entry.server.close(); } catch { /* Continue shutdown. */ }
      }
      sessions.clear();
      await new Promise((resolve) => httpServer.close(resolve));
    },
  };
}

module.exports = { startMcpBridge };

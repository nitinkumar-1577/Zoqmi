const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ChatGPTPlan } = require("./chatgpt-plan");

function storage() {
  const key = crypto.createHash("sha256").update("ZOQMI test-only credential store").digest();
  return {
    isEncryptionAvailable: () => true,
    encryptString: (value) => {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      return Buffer.concat([Buffer.from("E1"), iv, cipher.getAuthTag(), encrypted]);
    },
    decryptString: (encrypted) => {
      const bytes = Buffer.from(encrypted);
      if (bytes.length < 30 || bytes.subarray(0, 2).toString() !== "E1")
        throw Error("not encrypted");
      const iv = bytes.subarray(2, 14);
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      // The final 16 bytes before ciphertext end are the GCM authentication tag.
      const ciphertext = bytes.subarray(14, -16);
      decipher.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    },
  };
}
function response(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}
function signedIdentity(privateKey, clientId, nonce, now = Date.now()) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "RS256", kid: "zoqmi-test-key" });
  const claims = encode({
    iss: "https://auth.openai.com",
    aud: clientId,
    sub: "zoqmi-test-subject",
    name: "ZOQMI Test",
    email: "zoqmi@example.invalid",
    iat: Math.floor(now / 1000),
    exp: Math.floor(now / 1000) + 3600,
    nonce,
  });
  const signingInput = header + "." + claims;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(signingInput), privateKey).toString("base64url");
  return signingInput + "." + signature;
}
async function tempFolder() {
  return fs.promises.mkdtemp(path.join(os.tmpdir(), "zoqmi-chatgpt-plan-"));
}

test("direct ChatGPT sign-in validates OIDC, encrypts tokens, and lists visible models", async () => {
  const folder = await tempFolder();
  const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...pair.publicKey.export({ format: "jwk" }), kid: "zoqmi-test-key", use: "sig", alg: "RS256" };
  const clientId = "zoqmi-test-client-123";
  let nonce;
  let identityToken;
  const discovery = {
    issuer: "https://auth.openai.com",
    authorization_endpoint: "https://auth.openai.com/authorize",
    token_endpoint: "https://auth.openai.com/token",
    jwks_uri: "https://auth.openai.com/keys",
    revocation_endpoint: "https://auth.openai.com/revoke",
  };
  const request = async (url, init = {}) => {
    const address = String(url);
    if (address.endsWith("/.well-known/openid-configuration")) return response(discovery);
    if (address.endsWith("/keys")) return response({ keys: [jwk] });
    if (address.endsWith("/revoke")) {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("client_id"), clientId);
      assert.equal(form.get("token_type_hint"), "refresh_token");
      return new Response(null, { status: 200 });
    }
    if (address.endsWith("/token")) {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("client_id"), clientId);
      assert.equal(form.get("grant_type"), "authorization_code");
      assert.ok(form.get("code_verifier"));
      return response({
        token_type: "Bearer",
        access_token: "access-token-secret",
        refresh_token: "refresh-token-secret",
        id_token: identityToken,
        expires_in: 3600,
        scope: "openid profile offline_access resource.invoke chatgpt.tokens.use.direct",
      });
    }
    if (address === "https://api.openai.com/v1/models") {
      assert.equal(init.headers.authorization, "Bearer access-token-secret");
      return response({ models: [
        { slug: "gpt-6.1-terra", display_name: "GPT 6.1 Terra", visibility: "list" },
        { slug: "hidden-model", display_name: "Hidden", visibility: "hidden" },
      ] });
    }
    throw Error("Unexpected request in test: " + address);
  };
  const client = new ChatGPTPlan({
    userDataPath: folder,
    safeStorage: storage(),
    request,
    openBrowser: async (address) => {
      const auth = new URL(address);
      assert.equal(auth.origin, "https://auth.openai.com");
      assert.equal(auth.searchParams.get("client_id"), "dynamic_agent_client");
      assert.equal(auth.searchParams.get("agent_name_hint"), "ZOQMI");
      assert.match(auth.searchParams.get("ext_agent_host_id"), /^urn:uuid:/);
      assert.equal(auth.searchParams.get("resource"), "https://api.openai.com/v1");
      assert.ok(auth.searchParams.get("code_challenge"));
      assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
      nonce = auth.searchParams.get("nonce");
      identityToken = signedIdentity(pair.privateKey, clientId, nonce);
      const redirect = new URL(auth.searchParams.get("redirect_uri"));
      const callback = new URL(redirect.href);
      callback.searchParams.set("code", "one-time-code");
      callback.searchParams.set("state", auth.searchParams.get("state"));
      callback.searchParams.set("client_id", clientId);
      const result = await fetch(callback);
      assert.equal(result.status, 200);
    },
  });
  try {
    const state = await client.signIn();
    assert.deepEqual(state, {
      status: "connected",
      sharing: true,
      name: "ZOQMI Test",
      email: "zoqmi@example.invalid",
    });
    const encrypted = fs.readFileSync(path.join(folder, "chatgpt-plan.enc"));
    assert.equal(encrypted.includes(Buffer.from("access-token-secret")), false);
    assert.equal(encrypted.includes(Buffer.from("refresh-token-secret")), false);
    assert.deepEqual(await client.listModels(), [
      { id: "gpt-6.1-terra", name: "GPT 6.1 Terra" },
    ]);
    assert.deepEqual(
      await client.disconnect(),
      {
        status: "disconnected",
        sharing: false,
        name: "ZOQMI Test",
        email: "zoqmi@example.invalid",
        revocationConfirmed: true,
      },
    );
    assert.equal(fs.existsSync(path.join(folder, "chatgpt-plan.enc")), false);
    assert.equal(fs.existsSync(path.join(folder, "chatgpt-registration.enc")), true);
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
});

test("direct ChatGPT sign-in fails closed when plan-usage permission is not granted", async () => {
  const folder = await tempFolder();
  const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...pair.publicKey.export({ format: "jwk" }), kid: "zoqmi-test-key", use: "sig", alg: "RS256" };
  const clientId = "zoqmi-test-client-456";
  let identityToken;
  const discovery = {
    issuer: "https://auth.openai.com",
    authorization_endpoint: "https://auth.openai.com/authorize",
    token_endpoint: "https://auth.openai.com/token",
    jwks_uri: "https://auth.openai.com/keys",
  };
  const request = async (url) => {
    const address = String(url);
    if (address.endsWith("/.well-known/openid-configuration")) return response(discovery);
    if (address.endsWith("/keys")) return response({ keys: [jwk] });
    if (address.endsWith("/token")) return response({
      token_type: "Bearer",
      access_token: "access",
      refresh_token: "refresh",
      id_token: identityToken,
      expires_in: 3600,
      scope: "openid profile offline_access resource.invoke",
    });
    throw Error("Unexpected request in test.");
  };
  const client = new ChatGPTPlan({
    userDataPath: folder,
    safeStorage: storage(),
    request,
    openBrowser: async (address) => {
      const auth = new URL(address);
      identityToken = signedIdentity(pair.privateKey, clientId, auth.searchParams.get("nonce"));
      const callback = new URL(auth.searchParams.get("redirect_uri"));
      callback.searchParams.set("code", "one-time-code");
      callback.searchParams.set("state", auth.searchParams.get("state"));
      callback.searchParams.set("client_id", clientId);
      const result = await fetch(callback);
      assert.equal(result.status, 200);
    },
  });
  try {
    await assert.rejects(client.signIn(), /plan-usage permission was not granted/);
    assert.equal(fs.existsSync(path.join(folder, "chatgpt-plan.enc")), false);
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
});

test("ChatGPT plan credentials require operating-system encryption", () => {
  const client = new ChatGPTPlan({
    userDataPath: path.join(os.tmpdir(), "zoqmi-secure-store-test"),
    safeStorage: {
      isEncryptionAvailable: () => false,
      encryptString: () => { throw Error("unavailable"); },
      decryptString: () => { throw Error("unavailable"); },
    },
    openBrowser: async () => {},
  });
  assert.throws(() => client.session(), /credential encryption is unavailable/);
});

test("disconnect removes an unreadable encrypted ChatGPT credential file", async () => {
  const folder = await tempFolder();
  const file = path.join(folder, "chatgpt-plan.enc");
  fs.writeFileSync(file, "damaged");
  const client = new ChatGPTPlan({
    userDataPath: folder,
    safeStorage: storage(),
    openBrowser: async () => {},
  });
  try {
    assert.deepEqual(
      await client.disconnect(),
      { status: "disconnected", sharing: false, revocationConfirmed: false },
    );
    assert.equal(fs.existsSync(file), false);
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
});

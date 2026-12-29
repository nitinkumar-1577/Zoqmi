// Direct Sign in with ChatGPT plan access.
// Implements the public OAuth/OIDC flow independently. Secrets are encrypted
// with Electron safeStorage; no Codex CLI process or API key is used.
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const ISSUER = "https://auth.openai.com";
const RESOURCE = "https://api.openai.com/v1";
const SHARING_SCOPE = "chatgpt.tokens.use.direct";
const SCOPES = "openid profile email offline_access resource.invoke " + SHARING_SCOPE;
const CALLBACK_PATH = "/auth/callback";
const randomValue = () => crypto.randomBytes(32).toString("base64url");

function safeUrl(value) {
  try {
    const url = new URL(value);
    if (url.origin !== ISSUER || url.protocol !== "https:" || url.username || url.password)
      throw Error();
    return url.href;
  } catch {
    throw Error("ChatGPT sign-in returned an untrusted address.");
  }
}
function readJwt(token) {
  if (typeof token !== "string") throw Error("ChatGPT did not return a verifiable identity.");
  const parts = token.split(".");
  if (parts.length !== 3) throw Error("ChatGPT returned an invalid identity token.");
  try {
    return {
      signingInput: parts[0] + "." + parts[1],
      header: JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")),
      claims: JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")),
      signature: Buffer.from(parts[2], "base64url"),
    };
  } catch {
    throw Error("ChatGPT returned an invalid identity token.");
  }
}
function tokenError(body, status) {
  const code = typeof body?.error === "string" ? body.error : "";
  if (code === "access_denied") return Error("ChatGPT sign-in was cancelled.");
  if (code === "invalid_grant" || code === "invalid_refresh_token")
    return Error("The saved ChatGPT connection expired. Sign in again.");
  if (status === 429) return Error("ChatGPT sign-in is being rate limited. Try again shortly.");
  if (status === 403 || code === "subscription_sharing_user_not_eligible")
    return Error("This ChatGPT account or workspace is not eligible to share plan usage with ZOQMI.");
  return Error("ChatGPT could not complete the sign-in request. Try again.");
}
async function jsonFetch(request, url, init, label) {
  let response;
  try {
    response = await request(url, {
      ...init,
      redirect: "error",
      signal: init?.signal || AbortSignal.timeout(30000),
    });
  } catch {
    throw Error("Could not reach ChatGPT. Check your internet connection and try again.");
  }
  let body;
  try { body = await response.json(); }
  catch { throw Error("ChatGPT returned an unexpected " + label + " response."); }
  if (!response.ok) throw tokenError(body, response.status);
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw Error("ChatGPT returned an invalid " + label + " response.");
  return body;
}

class ChatGPTPlan {
  constructor({ userDataPath, safeStorage, openBrowser, request = fetch }) {
    if (!path.isAbsolute(userDataPath || ""))
      throw Error("ChatGPT secure storage path is unavailable.");
    if (!safeStorage || typeof safeStorage.encryptString !== "function" ||
        typeof safeStorage.decryptString !== "function" ||
        typeof safeStorage.isEncryptionAvailable !== "function")
      throw Error("The operating-system credential store is unavailable.");
    this.file = path.join(userDataPath, "chatgpt-plan.enc");
    this.registrationFile = path.join(userDataPath, "chatgpt-registration.enc");
    this.hostFile = path.join(userDataPath, "chatgpt-host-id");
    this.safeStorage = safeStorage;
    this.openBrowser = openBrowser;
    this.request = request;
    this.refreshing = null;
    this.discoveryPromise = null;
  }
  encryptionReady() {
    if (!this.safeStorage.isEncryptionAvailable())
      throw Error("Windows credential encryption is unavailable. Unlock your Windows account and restart ZOQMI.");
  }
  read() {
    this.encryptionReady();
    try {
      const encrypted = fs.readFileSync(this.file);
      const value = JSON.parse(this.safeStorage.decryptString(encrypted));
      if (!value || value.version !== 1 || typeof value.clientId !== "string" ||
          typeof value.accessToken !== "string" || !value.accessToken ||
          typeof value.refreshToken !== "string" || !value.refreshToken ||
          typeof value.expiresAt !== "number" || !Number.isFinite(value.expiresAt) ||
          !Array.isArray(value.scopes) ||
          (value.pendingRefresh !== undefined &&
            (!value.pendingRefresh || typeof value.pendingRefresh !== "object" ||
              typeof value.pendingRefresh.idToken !== "string" || !value.pendingRefresh.idToken ||
              typeof value.pendingRefresh.receivedAt !== "number" || !Number.isSafeInteger(value.pendingRefresh.receivedAt) ||
              !Array.isArray(value.pendingRefresh.scopes) ||
              !value.pendingRefresh.credentials ||
              typeof value.pendingRefresh.credentials.accessToken !== "string" ||
              typeof value.pendingRefresh.credentials.refreshToken !== "string" ||
              typeof value.pendingRefresh.credentials.expiresAt !== "number" ||
              !Number.isFinite(value.pendingRefresh.credentials.expiresAt))))
        throw Error();
      return value;
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw Error("The encrypted ChatGPT connection could not be read. Disconnect it and sign in again.");
    }
  }
  write(value) {
    this.encryptionReady();
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const encrypted = this.safeStorage.encryptString(JSON.stringify(value));
    const temporary = this.file + "." + crypto.randomUUID() + ".tmp";
    try {
      fs.writeFileSync(temporary, encrypted, { mode: 0o600, flag: "wx" });
      fs.renameSync(temporary, this.file);
    } catch (error) {
      try { fs.rmSync(temporary, { force: true }); } catch {}
      throw Error("ZOQMI could not securely save the ChatGPT connection.");
    }
  }
  readRegistration() {
    this.encryptionReady();
    try {
      const value = JSON.parse(
        this.safeStorage.decryptString(fs.readFileSync(this.registrationFile)),
      );
      if (!value || value.version !== 1 || typeof value.clientId !== "string" ||
          !/^[a-zA-Z0-9_-]{1,200}$/.test(value.clientId) ||
          value.clientId === "dynamic_agent_client")
        throw Error();
      return value;
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw Error("The saved ChatGPT registration could not be read. Disconnect it and sign in again.");
    }
  }
  writeRegistration(value) {
    this.encryptionReady();
    fs.mkdirSync(path.dirname(this.registrationFile), { recursive: true });
    const temporary = this.registrationFile + "." + crypto.randomUUID() + ".tmp";
    try {
      fs.writeFileSync(
        temporary,
        this.safeStorage.encryptString(JSON.stringify(value)),
        { mode: 0o600, flag: "wx" },
      );
      fs.renameSync(temporary, this.registrationFile);
    } catch {
      try { fs.rmSync(temporary, { force: true }); } catch {}
      throw Error("ZOQMI could not securely save the ChatGPT registration.");
    }
  }
  hostId() {
    try {
      const saved = fs.readFileSync(this.hostFile, "utf8").trim();
      if (/^urn:uuid:[0-9a-f-]{36}$/i.test(saved)) return saved;
      if (/^[0-9a-f-]{36}$/i.test(saved)) {
        const host = "urn:uuid:" + saved;
        fs.writeFileSync(this.hostFile, host, { mode: 0o600 });
        return host;
      }
    } catch {}
    const value = "urn:uuid:" + crypto.randomUUID();
    fs.mkdirSync(path.dirname(this.hostFile), { recursive: true });
    const temporary = this.hostFile + "." + crypto.randomUUID() + ".tmp";
    fs.writeFileSync(temporary, value, { mode: 0o600, flag: "wx" });
    try { fs.renameSync(temporary, this.hostFile); }
    catch {
      try { fs.rmSync(temporary, { force: true }); } catch {}
      try {
        const saved = fs.readFileSync(this.hostFile, "utf8").trim();
        if (/^urn:uuid:[0-9a-f-]{36}$/i.test(saved)) return saved;
        if (/^[0-9a-f-]{36}$/i.test(saved)) return "urn:uuid:" + saved;
      } catch {}
      throw Error("ZOQMI could not register this device for ChatGPT sign-in.");
    }
    return value;
  }
  async discovery() {
    this.discoveryPromise ??= (async () => {
      const data = await jsonFetch(this.request, ISSUER + "/.well-known/openid-configuration", {}, "sign-in configuration");
      if (data.issuer !== ISSUER) throw Error("ChatGPT sign-in issuer could not be verified.");
      for (const key of ["authorization_endpoint", "token_endpoint", "jwks_uri"])
        safeUrl(data[key]);
      if (data.revocation_endpoint) safeUrl(data.revocation_endpoint);
      return data;
    })().catch((error) => {
      this.discoveryPromise = null;
      throw error;
    });
    return this.discoveryPromise;
  }
  async verifyIdentity(token, clientId, nonce, receivedAt) {
    const discovery = await this.discovery();
    const jwt = readJwt(token);
    if (jwt.header.alg !== "RS256" || typeof jwt.header.kid !== "string")
      throw Error("ChatGPT returned an unsupported identity signature.");
    const jwks = await jsonFetch(this.request, safeUrl(discovery.jwks_uri), {}, "identity key");
    if (!Array.isArray(jwks.keys)) throw Error("ChatGPT identity keys could not be verified.");
    const jwk = jwks.keys.find((key) => key?.kid === jwt.header.kid && key?.kty === "RSA" &&
      typeof key.n === "string" && typeof key.e === "string");
    if (!jwk) throw Error("ChatGPT identity signing key was not found.");
    let valid = false;
    try {
      const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
      valid = crypto.verify("RSA-SHA256", Buffer.from(jwt.signingInput), publicKey, jwt.signature);
    } catch {}
    const claims = jwt.claims;
    const now = Math.floor((receivedAt ?? Date.now()) / 1000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!valid || claims.iss !== discovery.issuer || !audiences.includes(clientId) ||
        (audiences.length > 1 && claims.azp !== clientId) ||
        (claims.azp !== undefined && claims.azp !== clientId) ||
        typeof claims.sub !== "string" || !claims.sub ||
        typeof claims.exp !== "number" || claims.exp <= now - 5 ||
        typeof claims.iat !== "number" || claims.iat > now + 60 ||
        (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > now + 5)) ||
        (nonce !== undefined && claims.nonce !== nonce))
      throw Error("ChatGPT identity verification failed. Start sign-in again.");
    return {
      subject: claims.sub,
      identity: {
        ...(typeof claims.name === "string" ? { name: claims.name.slice(0, 120) } : {}),
        ...(typeof claims.email === "string" ? { email: claims.email.slice(0, 254) } : {}),
      },
    };
  }
  async tokenRequest(endpoint, form) {
    return jsonFetch(this.request, safeUrl(endpoint), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: form.toString(),
    }, "authorization");
  }
  async callback(expectedState, savedClientId, signal) {
    let finish;
    let settled = false;
    const result = new Promise((resolve, reject) => {
      finish = (error, value) => {
        if (settled) return;
        settled = true;
        if (error) reject(error);
        else resolve(value);
      };
    });
    const server = http.createServer((req, res) => {
      const address = server.address();
      if (!address || typeof address === "string") {
        res.writeHead(404).end("Not found");
        return;
      }
      const origin = "http://127.0.0.1:" + address.port;
      let url;
      try { url = new URL(req.url || "/", origin); }
      catch { res.writeHead(400).end("Invalid request"); return; }
      if (req.method !== "GET" || req.headers.host !== "127.0.0.1:" + address.port ||
          url.origin !== origin || url.pathname !== CALLBACK_PATH) {
        res.writeHead(404).end("Not found");
        return;
      }
      if (url.searchParams.getAll("state").length !== 1 || url.searchParams.get("state") !== expectedState) {
        res.writeHead(400).end("Invalid sign-in state. Return to the ZOQMI sign-in tab.");
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end("<!doctype html><meta charset=utf-8><title>ZOQMI</title><h2>Return to ZOQMI</h2><p>ChatGPT sign-in is being verified. You can close this tab.</p>");
      if (url.searchParams.has("error")) {
        finish(Error(url.searchParams.get("error") === "access_denied" ? "ChatGPT sign-in was cancelled." : "ChatGPT did not complete sign-in."));
        return;
      }
      const code = url.searchParams.get("code");
      const returnedClientId = url.searchParams.get("client_id");
      const clientId = returnedClientId !== null ? returnedClientId : savedClientId;
      if (!code || url.searchParams.getAll("code").length !== 1 ||
          url.searchParams.getAll("client_id").length > 1 ||
          !clientId || !/^[a-zA-Z0-9_-]{1,200}$/.test(clientId) ||
          clientId === "dynamic_agent_client" ||
          (savedClientId && returnedClientId && savedClientId !== returnedClientId)) {
        finish(Error("ChatGPT did not finish registering ZOQMI. Start sign-in again."));
        return;
      }
      finish(null, { code, clientId });
    });
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      signal?.removeEventListener("abort", abort);
      server.close();
      server.closeAllConnections?.();
    };
    const abort = () => finish(Error("ChatGPT sign-in was cancelled."));
    try {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen({ port: 0, host: "127.0.0.1" }, () => {
          server.removeListener("error", reject);
          resolve();
        });
      });
      const address = server.address();
      if (!address || typeof address === "string") throw Error("ZOQMI could not open a secure sign-in callback.");
      const uri = "http://127.0.0.1:" + address.port + CALLBACK_PATH;
      signal?.addEventListener("abort", abort, { once: true });
      let timer;
      const timed = Promise.race([
        result,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error("ChatGPT sign-in timed out. Try again.")), 180000);
          timer.unref?.();
        }),
      ]).finally(() => clearTimeout(timer));
      return { uri, result: timed, close };
    } catch (error) {
      close();
      throw error;
    }
  }
  async signIn() {
    this.encryptionReady();
    let previous = null;
    let registration = null;
    try {
      previous = this.read();
      registration = previous || this.readRegistration();
    } catch {
      // A damaged encrypted record must not prevent a fresh, explicit sign-in.
      try { fs.rmSync(this.file, { force: true }); } catch {}
      try { fs.rmSync(this.registrationFile, { force: true }); } catch {}
    }
    const endpoints = await this.discovery();
    const state = randomValue();
    const nonce = randomValue();
    const verifier = randomValue();
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    const controller = new AbortController();
    const listener = await this.callback(state, registration?.clientId, controller.signal);
    try {
      const returning = !!registration?.clientId;
      const authorization = new URL(safeUrl(endpoints.authorization_endpoint));
      const parameters = {
        client_id: registration?.clientId || "dynamic_agent_client",
        response_type: "code",
        redirect_uri: listener.uri,
        scope: SCOPES,
        resource: RESOURCE,
        state,
        nonce,
        code_challenge_method: "S256",
        code_challenge: challenge,
        ext_agent_host_id: this.hostId(),
      };
      if (returning) {
        if (registration.idToken) parameters.id_token_hint = registration.idToken;
        if (registration.identity?.email) parameters.login_hint = registration.identity.email;
        if (!registration.scopes?.includes(SHARING_SCOPE)) parameters.prompt = "consent";
      } else {
        parameters.agent_name_hint = "ZOQMI";
      }
      authorization.search = new URLSearchParams(parameters).toString();
      if (typeof this.openBrowser !== "function") throw Error("ZOQMI could not open your browser for ChatGPT sign-in.");
      await this.openBrowser(authorization.href);
      const returned = await listener.result;
      listener.close();
      if (registration?.clientId && returned.clientId !== registration.clientId)
        throw Error("ChatGPT returned a different registration. Your saved account was not changed.");
      // Persist the issued ID before exchanging the one-time code. If this code
      // expires, the next attempt reuses the same registration rather than
      // accidentally creating another ZOQMI client.
      const issued = {
        version: 1,
        clientId: returned.clientId,
        extAgentHostId: this.hostId(),
        ...(registration?.identity ? { identity: registration.identity } : {}),
        ...(registration?.idToken ? { idToken: registration.idToken } : {}),
      };
      this.writeRegistration(issued);
      const data = await this.tokenRequest(endpoints.token_endpoint, new URLSearchParams({
        grant_type: "authorization_code",
        client_id: returned.clientId,
        code: returned.code,
        code_verifier: verifier,
        redirect_uri: listener.uri,
        resource: RESOURCE,
      }));
      if (data.token_type !== "Bearer" && data.token_type !== "bearer" ||
          typeof data.access_token !== "string" || !data.access_token ||
          typeof data.refresh_token !== "string" || !data.refresh_token ||
          typeof data.id_token !== "string" || typeof data.expires_in !== "number" ||
          !Number.isFinite(data.expires_in) || data.expires_in <= 0 ||
          typeof data.scope !== "string")
        throw Error("ChatGPT did not return all the credentials and permissions ZOQMI needs.");
      const identity = await this.verifyIdentity(data.id_token, returned.clientId, nonce);
      const expectedSubject = previous?.subject || registration?.subject;
      if (expectedSubject && identity.subject !== expectedSubject)
        throw Error("The signed-in ChatGPT account does not match the selected saved account. Your existing connection was not changed.");
      const scopes = data.scope.split(/\s+/).filter(Boolean);
      // Retain validated identity and issued registration even when the user
      // chooses identity-only access; a later consent attempt reuses this client.
      this.writeRegistration({
        version: 1,
        clientId: returned.clientId,
        extAgentHostId: this.hostId(),
        subject: identity.subject,
        identity: identity.identity,
        idToken: data.id_token,
        scopes,
      });
      if (!scopes.includes("resource.invoke") || !scopes.includes(SHARING_SCOPE))
        throw Error("ChatGPT sign-in completed, but plan-usage permission was not granted. Choose Continue with ChatGPT again and approve plan usage if your account is eligible.");
      this.write({
        version: 1,
        clientId: returned.clientId,
        extAgentHostId: this.hostId(),
        subject: identity.subject,
        identity: identity.identity,
        idToken: data.id_token,
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: Date.now() + data.expires_in * 1000,
        ...(data.earliest_refresh_at !== undefined ? { earliestRefreshAt: data.earliest_refresh_at } : {}),
        scopes,
      });
      try { fs.rmSync(this.registrationFile, { force: true }); } catch {}
      return this.session();
    } finally {
      listener.close();
    }
  }
  session() {
    const saved = this.read();
    if (!saved) {
      let registration = null;
      try { registration = this.readRegistration(); } catch {}
      return {
        status: "disconnected",
        sharing: false,
        ...(registration?.identity?.name ? { name: registration.identity.name } : {}),
        ...(registration?.identity?.email ? { email: registration.identity.email } : {}),
        ...(this.lastRevocationConfirmed !== undefined
          ? { revocationConfirmed: this.lastRevocationConfirmed }
          : {}),
      };
    }
    return {
      status: "connected",
      sharing: saved.scopes.includes(SHARING_SCOPE),
      ...(saved.identity?.name ? { name: saved.identity.name } : {}),
      ...(saved.identity?.email ? { email: saved.identity.email } : {}),
    };
  }
  async refresh(saved) {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      let rotation = saved.pendingRefresh;
      if (!rotation) {
        const endpoints = await this.discovery();
        const earliest = typeof saved.earliestRefreshAt === "number"
          ? saved.earliestRefreshAt * 1000
          : typeof saved.earliestRefreshAt === "string"
            ? Date.parse(saved.earliestRefreshAt)
            : 0;
        if (earliest > Date.now() && saved.expiresAt <= Date.now())
          throw Error("ChatGPT is not ready to renew this connection yet. Try again shortly.");
        const data = await this.tokenRequest(endpoints.token_endpoint, new URLSearchParams({
          grant_type: "refresh_token",
          client_id: saved.clientId,
          refresh_token: saved.refreshToken,
          resource: RESOURCE,
        }));
        if ((data.token_type !== "Bearer" && data.token_type !== "bearer") ||
            typeof data.access_token !== "string" || !data.access_token ||
            typeof data.refresh_token !== "string" || !data.refresh_token ||
            typeof data.expires_in !== "number" || !Number.isFinite(data.expires_in) || data.expires_in <= 0 ||
            (data.scope !== undefined && typeof data.scope !== "string") ||
            (data.id_token !== undefined && (typeof data.id_token !== "string" || !data.id_token)))
          throw Error("ChatGPT could not renew the secure connection. Sign in again.");
        const scopes = typeof data.scope === "string"
          ? data.scope.split(/\s+/).filter(Boolean)
          : saved.scopes;
        if (!scopes.includes("resource.invoke") || !scopes.includes(SHARING_SCOPE))
          throw Error("ChatGPT no longer grants ZOQMI permission to use plan allowance. Sign in again.");
        const credentials = {
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          expiresAt: Date.now() + data.expires_in * 1000,
          ...(data.earliest_refresh_at !== undefined ? { earliestRefreshAt: data.earliest_refresh_at } : {}),
        };
        if (typeof data.id_token === "string") {
          rotation = {
            credentials,
            scopes,
            idToken: data.id_token,
            receivedAt: Date.now(),
          };
          // Persist token rotation before fetching JWKS or verifying identity.
          // If the app exits or the network fails, the new refresh token is not lost.
          this.write({ ...saved, pendingRefresh: rotation });
        } else {
          const next = { ...saved, ...credentials, scopes };
          delete next.pendingRefresh;
          this.write(next);
          return next;
        }
      }
      const identity = await this.verifyIdentity(
        rotation.idToken,
        saved.clientId,
        undefined,
        rotation.receivedAt,
      );
      if (identity.subject !== saved.subject)
        throw Error("The saved ChatGPT account changed. Sign in again to protect your account.");
      const next = {
        ...saved,
        ...rotation.credentials,
        scopes: rotation.scopes,
        idToken: rotation.idToken,
        identity: identity.identity,
      };
      delete next.pendingRefresh;
      this.write(next);
      return next;
    })().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }
  async accessToken() {
    const saved = this.read();
    if (!saved) throw Error("Sign in with ChatGPT in ZOQMI Settings first.");
    if (!saved.scopes.includes(SHARING_SCOPE))
      throw Error("This ChatGPT connection does not have permission to use plan allowance.");
    if (saved.pendingRefresh || saved.expiresAt <= Date.now() + 60000) {
      const earliest = typeof saved.earliestRefreshAt === "number"
        ? saved.earliestRefreshAt * 1000
        : typeof saved.earliestRefreshAt === "string"
          ? Date.parse(saved.earliestRefreshAt)
          : 0;
      if (!saved.pendingRefresh && earliest > Date.now() && saved.expiresAt > Date.now())
        return saved.accessToken;
      const renewed = await this.refresh(saved);
      return renewed.accessToken;
    }
    return saved.accessToken;
  }
  async listModels() {
    const token = await this.accessToken();
    const body = await jsonFetch(this.request, RESOURCE + "/models", {
      headers: { authorization: "Bearer " + token, accept: "application/json" },
    }, "model list");
    if (!Array.isArray(body.models))
      throw Error("ChatGPT returned an unexpected model list. Try again.");
    return body.models
      .filter((model) => model && model.visibility === "list" &&
        typeof model.slug === "string" && model.slug.trim() &&
        typeof model.display_name === "string" && model.display_name.trim())
      .map((model) => ({
        id: model.slug,
        name: model.display_name,
        ...(Array.isArray(model.input_modalities) ? { inputModalities: model.input_modalities } : {}),
      }));
  }
  async authorization() {
    return "Bearer " + await this.accessToken();
  }
  async disconnect() {
    let saved = null;
    let revoked = false;
    try { saved = this.read(); } catch {}
    if (saved) {
      // Keep the verified account and issued registration for future sign-in.
      // Sign-out removes the ID-token hint as required by the SIWC flow.
      this.writeRegistration({
        version: 1,
        clientId: saved.clientId,
        extAgentHostId: saved.extAgentHostId || this.hostId(),
        subject: saved.subject,
        identity: saved.identity,
        scopes: [],
      });
      try {
        const endpoints = await this.discovery();
        if (endpoints.revocation_endpoint) {
          const response = await this.request(safeUrl(endpoints.revocation_endpoint), {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              token: saved.refreshToken,
              token_type_hint: "refresh_token",
              client_id: saved.clientId,
            }).toString(),
            redirect: "error",
            signal: AbortSignal.timeout(10000),
          });
          revoked = response.status === 200;
        }
      } catch {}
    }
    try { fs.rmSync(this.file, { force: true }); }
    catch { throw Error("ZOQMI could not remove the encrypted ChatGPT connection."); }
    this.lastRevocationConfirmed = revoked;
    return { ...this.session(), revocationConfirmed: revoked };
  }
}
module.exports = { ChatGPTPlan, SHARING_SCOPE, readJwt };

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const clientId = process.env.X_OAUTH2_CLIENT_ID?.trim();
const clientSecret = process.env.X_OAUTH2_CLIENT_SECRET?.trim();
const redirectUri = process.env.X_OAUTH2_REDIRECT_URI?.trim() || "http://127.0.0.1:8787/callback";
const tokenPath = process.env.X_OAUTH2_TOKEN_PATH?.trim() || "./data/x-oauth-tokens.json";
const scopes = ["tweet.read", "tweet.write", "users.read", "offline.access"];

function saveTokenStore(tokens) {
  fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
  fs.writeFileSync(tokenPath, `${JSON.stringify(tokens, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(tokenPath, 0o600);
}

async function exchangeCode(code, verifier) {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier
  });
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };

  if (clientSecret) {
    headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
  } else {
    form.set("client_id", clientId);
  }

  const response = await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers,
    body: form
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`OAuth token exchange gagal (HTTP ${response.status}): ${JSON.stringify(body).slice(0, 400)}`);
  }
  if (!body.access_token || !body.refresh_token) {
    throw new Error("X tidak mengembalikan access_token dan refresh_token. Pastikan scope offline.access aktif.");
  }
  return {
    ...body,
    expires_at: Date.now() + Number(body.expires_in ?? 7200) * 1000
  };
}

async function main() {
  if (!clientId) throw new Error("X_OAUTH2_CLIENT_ID wajib diisi pada .env.");

  const callback = new URL(redirectUri);
  if (callback.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(callback.hostname)) {
    throw new Error("Untuk auth setup lokal, redirect URI harus menggunakan http://127.0.0.1 atau http://localhost.");
  }

  const state = crypto.randomBytes(32).toString("hex");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const authorizeUrl = new URL("https://x.com/i/oauth2/authorize");
  authorizeUrl.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: scopes.join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256"
  }).toString();

  const server = http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url, redirectUri);
    if (requestUrl.pathname !== callback.pathname) {
      response.writeHead(404).end("Not found");
      return;
    }

    if (requestUrl.searchParams.get("state") !== state) {
      response.writeHead(400).end("Invalid OAuth state. Re-run npm run auth:x.");
      server.close();
      return;
    }

    const error = requestUrl.searchParams.get("error");
    const code = requestUrl.searchParams.get("code");
    if (error || !code) {
      response.writeHead(400).end("X authorization was denied or did not return a code.");
      server.close();
      console.error(`X authorization failed: ${error ?? "authorization code missing"}`);
      return;
    }

    try {
      const tokens = await exchangeCode(code, verifier);
      saveTokenStore(tokens);
      response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" })
        .end("X account connected. You may close this page.");
      console.log(`OAuth 2.0 token tersimpan dengan permission file 600: ${tokenPath}`);
    } catch (exchangeError) {
      response.writeHead(500).end("Token exchange failed. Check the terminal output.");
      console.error(exchangeError.message);
    } finally {
      server.close();
    }
  });

  server.on("error", (error) => {
    console.error(`Callback server gagal: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(Number(callback.port || 80), callback.hostname, () => {
    console.log("Buka URL ini, lalu izinkan akses ke akun X:");
    console.log(authorizeUrl.toString());
    console.log(`Menunggu callback di ${redirectUri}`);
  });

  const timeout = setTimeout(() => {
    console.error("Waktu tunggu OAuth habis. Jalankan kembali npm run auth:x.");
    server.close();
  }, 5 * 60 * 1000);
  timeout.unref();
  server.on("close", () => clearTimeout(timeout));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

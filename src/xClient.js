import fs from "node:fs";
import path from "node:path";

function readTokenStore(tokenPath) {
  try {
    const tokens = JSON.parse(fs.readFileSync(tokenPath, "utf8"));
    if (!tokens.access_token) throw new Error("token file tidak berisi access_token");
    return tokens;
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`Token OAuth 2.0 belum tersedia. Jalankan "npm run auth:x" terlebih dahulu (${tokenPath})`);
    }
    throw new Error(`Gagal membaca token OAuth 2.0: ${error.message}`);
  }
}

function saveTokenStore(tokenPath, tokens) {
  fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
  fs.writeFileSync(tokenPath, `${JSON.stringify(tokens, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(tokenPath, 0o600);
}

async function requestRefreshToken({ clientId, clientSecret, refreshToken }) {
  const form = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken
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
    throw new Error(`OAuth 2.0 token refresh gagal (HTTP ${response.status}): ${JSON.stringify(body).slice(0, 400)}`);
  }
  return body;
}

async function getValidAccessToken({ tokenPath, clientId, clientSecret }) {
  let tokens = readTokenStore(tokenPath);
  const expiresAt = Number(tokens.expires_at ?? 0);

  if (expiresAt > Date.now() + 60_000) return tokens.access_token;
  if (!tokens.refresh_token) {
    throw new Error("Access token kedaluwarsa dan refresh_token tidak tersedia. Jalankan kembali npm run auth:x.");
  }
  if (!clientId) throw new Error("X_OAUTH2_CLIENT_ID wajib diisi untuk memperbarui access token.");

  const refreshed = await requestRefreshToken({
    clientId,
    clientSecret,
    refreshToken: tokens.refresh_token
  });
  if (!refreshed.access_token) throw new Error("X tidak mengembalikan access_token saat refresh.");

  tokens = {
    ...tokens,
    ...refreshed,
    refresh_token: refreshed.refresh_token ?? tokens.refresh_token,
    expires_at: Date.now() + Number(refreshed.expires_in ?? 7200) * 1000
  };
  saveTokenStore(tokenPath, tokens);
  return tokens.access_token;
}

export async function publishTweet({ text, dryRun, credentials }) {
  if (dryRun) {
    return { dryRun: true, tweetId: null };
  }

  const accessToken = await getValidAccessToken(credentials);
  const response = await fetch("https://api.x.com/2/tweets", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ text })
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`X API HTTP ${response.status}: ${JSON.stringify(body).slice(0, 500)}`);
  }
  return { dryRun: false, tweetId: body.data?.id ?? null };
}

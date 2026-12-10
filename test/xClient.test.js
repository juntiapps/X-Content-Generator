import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { publishTweet } from "../src/xClient.js";

test("mengirim post dengan OAuth 2.0 user access token", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-oauth-"));
  const tokenPath = path.join(dir, "tokens.json");
  fs.writeFileSync(tokenPath, JSON.stringify({
    access_token: "user-access-token",
    expires_at: Date.now() + 60 * 60 * 1000
  }));
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return Response.json({ data: { id: "tweet-123" } }, { status: 201 });
  };

  try {
    const result = await publishTweet({
      text: "Contoh post",
      dryRun: false,
      credentials: { tokenPath }
    });
    assert.equal(result.tweetId, "tweet-123");
    assert.equal(request.options.headers.Authorization, "Bearer user-access-token");
    assert.equal(request.url, "https://api.x.com/2/tweets");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("memperbarui token yang kedaluwarsa dan menyimpan token rotasi", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-oauth-refresh-"));
  const tokenPath = path.join(dir, "tokens.json");
  fs.writeFileSync(tokenPath, JSON.stringify({
    access_token: "expired-token",
    refresh_token: "refresh-old",
    expires_at: Date.now() - 1
  }));
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith("/oauth2/token")) {
      return Response.json({
        access_token: "fresh-token",
        refresh_token: "refresh-new",
        expires_in: 7200
      });
    }
    return Response.json({ data: { id: "tweet-456" } }, { status: 201 });
  };

  try {
    const result = await publishTweet({
      text: "Contoh post",
      dryRun: false,
      credentials: {
        tokenPath,
        clientId: "client-id",
        clientSecret: "client-secret"
      }
    });
    const savedTokens = JSON.parse(fs.readFileSync(tokenPath, "utf8"));
    assert.equal(result.tweetId, "tweet-456");
    assert.equal(requests.length, 2);
    assert.match(requests[0].options.headers.Authorization, /^Basic /);
    assert.equal(savedTokens.refresh_token, "refresh-new");
    assert.equal(requests[1].options.headers.Authorization, "Bearer fresh-token");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

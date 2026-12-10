import test from "node:test";
import assert from "node:assert/strict";
import { isDashboardAuthorized } from "../src/dashboard.js";

test("menerima Basic Authentication yang cocok", () => {
  const header = `Basic ${Buffer.from("admin:rahasia-kuat").toString("base64")}`;
  assert.equal(isDashboardAuthorized(header, "admin", "rahasia-kuat"), true);
});

test("menolak Basic Authentication yang salah", () => {
  const header = `Basic ${Buffer.from("admin:salah").toString("base64")}`;
  assert.equal(isDashboardAuthorized(header, "admin", "rahasia-kuat"), false);
  assert.equal(isDashboardAuthorized(undefined, "admin", "rahasia-kuat"), false);
  assert.equal(isDashboardAuthorized("Bearer token", "admin", "rahasia-kuat"), false);
});

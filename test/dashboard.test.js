import test from "node:test";
import assert from "node:assert/strict";
import { formatDashboardTime, isDashboardAuthorized } from "../src/dashboard.js";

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

test("memformat waktu dashboard ke WIB dalam format Indonesia", () => {
  assert.equal(formatDashboardTime("2026-12-11T01:07:18.314Z"), "11 Des 2026, 08:07 WIB");
  assert.equal(formatDashboardTime(undefined), "-");
  assert.equal(formatDashboardTime("tidak-valid"), "tidak-valid");
});

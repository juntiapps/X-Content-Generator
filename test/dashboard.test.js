import test from "node:test";
import assert from "node:assert/strict";
import { Script } from "node:vm";
import { formatDashboardTime, isDashboardAuthorized, startDashboard } from "../src/dashboard.js";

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

test("melayani health-check root tanpa autentikasi dan menjaga dashboard privat", async () => {
  const server = startDashboard({
    host: "127.0.0.1",
    port: 0,
    username: "admin",
    password: "rahasia-kuat",
    db: { prepare: () => ({ all: () => [] }) },
    getStatus: () => ({ Scheduler: "aktif" })
  });

  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    const rootResponse = await fetch(`http://127.0.0.1:${address.port}/`);
    const dashboardResponse = await fetch(`http://127.0.0.1:${address.port}/dashboard`);
    const apiResponse = await fetch(`http://127.0.0.1:${address.port}/api/status`);

    assert.equal(rootResponse.status, 200);
    assert.match(rootResponse.headers.get("content-type"), /^text\/html/);
    assert.equal(dashboardResponse.status, 401);
    assert.equal(apiResponse.status, 401);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

test("membatasi riwayat dan log per halaman serta menjepit halaman di luar rentang", async () => {
  const queries = [];
  const db = {
    prepare: (sql) => ({
      get: () => ({ total: sql.includes("FROM posts") ? 45 : 0 }),
      all: (...parameters) => {
        queries.push({ sql, parameters });
        return sql.includes("FROM posts")
          ? [{
            id: 25,
            slot: "pagi",
            day_of_week: "Senin",
            topic_summary: "Topik",
            post_text: "Teks post",
            tweet_id: null,
            status: "pending",
            created_at: "2026-12-11T01:07:18.314Z",
            updated_at: "2026-12-11T01:07:18.314Z"
          }]
          : [];
      }
    })
  };
  const server = startDashboard({
    host: "127.0.0.1",
    port: 0,
    username: "admin",
    password: "rahasia-kuat",
    db,
    getStatus: () => ({ Scheduler: "aktif" })
  });

  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const headers = { Authorization: `Basic ${Buffer.from("admin:rahasia-kuat").toString("base64")}` };
    const postsResponse = await fetch(`${baseUrl}/api/posts?page=2`, { headers });
    const posts = await postsResponse.json();
    const logsResponse = await fetch(`${baseUrl}/api/logs`, { headers });
    const logs = await logsResponse.json();
    const invalidResponse = await fetch(`${baseUrl}/api/posts?page=0`, { headers });
    const clampedResponse = await fetch(`${baseUrl}/api/posts?page=999`, { headers });
    const clamped = await clampedResponse.json();
    const dashboardResponse = await fetch(`${baseUrl}/dashboard`, { headers });
    const dashboard = await dashboardResponse.text();

    assert.equal(postsResponse.status, 200);
    assert.deepEqual(
      { page: posts.page, pageSize: posts.pageSize, total: posts.total, totalPages: posts.totalPages },
      { page: 2, pageSize: 20, total: 45, totalPages: 3 }
    );
    assert.equal(posts.items[0].created_at, "11 Des 2026, 08:07 WIB");
    assert.deepEqual(queries[0].parameters, [20, 20]);

    assert.equal(logsResponse.status, 200);
    assert.deepEqual(
      { page: logs.page, pageSize: logs.pageSize, total: logs.total, totalPages: logs.totalPages },
      { page: 1, pageSize: 20, total: 0, totalPages: 0 }
    );
    assert.deepEqual(queries[1].parameters, [20, 0]);

    assert.equal(invalidResponse.status, 400);
    assert.equal(clamped.page, 3);
    assert.deepEqual(queries[2].parameters, [20, 40]);
    assert.equal(dashboardResponse.status, 200);
    assert.match(dashboard, /posts-cards/);
    assert.match(dashboard, /Sebelumnya/);
    assert.match(dashboard, /@media \(min-width:760px\)/);
    assert.match(dashboard, /bootstrap@5\.3\.8\/dist\/css\/bootstrap\.min\.css/);
    assert.match(dashboard, /bootstrap@5\.3\.8\/dist\/js\/bootstrap\.bundle\.min\.js/);
    assert.match(dashboard, /class="container-fluid/);
    assert.match(dashboard, /col-12 col-lg-6/);
    assert.match(dashboard, /radial-gradient/);
    assert.match(dashboard, /status-card-success/);
    assert.match(dashboard, /logBadge/);
    const inlineScript = dashboard.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(inlineScript);
    assert.doesNotThrow(() => new Script(inlineScript[1]));
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

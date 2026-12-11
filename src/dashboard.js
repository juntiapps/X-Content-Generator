import http from "node:http";
import crypto from "node:crypto";

function json(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(value));
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

export function formatDashboardTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  const parts = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date).reduce((result, part) => {
    result[part.type] = part.value;
    return result;
  }, {});

  return `${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute} WIB`;
}

export function isDashboardAuthorized(authorization, username, password) {
  if (!authorization?.startsWith("Basic ")) return false;
  let decoded;
  try {
    decoded = Buffer.from(authorization.slice(6), "base64").toString("utf8");
  } catch {
    return false;
  }
  const separator = decoded.indexOf(":");
  if (separator < 0) return false;
  return safeEqual(decoded.slice(0, separator), username)
    && safeEqual(decoded.slice(separator + 1), password);
}

export function startDashboard({ host, port, username, password, db, getStatus }) {
  if (!username || !password) {
    throw new Error("DASHBOARD_USERNAME dan DASHBOARD_PASSWORD wajib diisi.");
  }

  const server = http.createServer(async (request, response) => {
    if (!isDashboardAuthorized(request.headers.authorization, username, password)) {
      response.writeHead(401, {
        "WWW-Authenticate": 'Basic realm="X Korea Autopost Dashboard"',
        "Cache-Control": "no-store"
      });
      response.end("Authentication required");
      return;
    }

    const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);

    if (request.method === "GET" && url.pathname === "/api/status") {
      json(response, 200, getStatus());
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/posts") {
      const limit = Math.min(Number(url.searchParams.get("limit") || 100), 500);
      const posts = db.prepare(`
        SELECT id, slot, day_of_week, topic_summary, post_text, tweet_id, status, created_at, updated_at
        FROM posts
        ORDER BY id DESC
        LIMIT ?
      `).all(limit);
      json(response, 200, posts.map((post) => ({
        ...post,
        created_at: formatDashboardTime(post.created_at),
        updated_at: formatDashboardTime(post.updated_at)
      })));
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/logs") {
      const limit = Math.min(Number(url.searchParams.get("limit") || 200), 1000);
      const logs = db.prepare(`
        SELECT id, level, message, created_at
        FROM app_logs
        ORDER BY id DESC
        LIMIT ?
      `).all(limit);
      json(response, 200, logs.map((log) => ({
        ...log,
        created_at: formatDashboardTime(log.created_at)
      })));
      return;
    }

    if (request.method !== "GET" || url.pathname !== "/") {
      json(response, 404, { error: "Not found" });
      return;
    }

    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    });
    response.end(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>X Korea Autopost</title>
  <style>
    :root { color-scheme: dark; --bg:#101318; --panel:#191d24; --line:#303744; --text:#eef2f7; --muted:#9da8b8; }
    * { box-sizing:border-box; }
    body { margin:0; background:var(--bg); color:var(--text); font:14px/1.5 system-ui,sans-serif; }
    main { max-width:1100px; margin:auto; padding:24px; }
    h1 { margin:0 0 16px; font-size:24px; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:12px; margin-bottom:20px; }
    .card,.panel { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:14px; }
    .label { color:var(--muted); font-size:12px; text-transform:uppercase; }
    .value { margin-top:4px; font-size:18px; }
    .panels { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
    .panel { min-width:0; overflow:auto; max-height:650px; }
    table { width:100%; border-collapse:collapse; }
    th,td { border-bottom:1px solid var(--line); padding:8px; text-align:left; vertical-align:top; }
    th { color:var(--muted); position:sticky; top:-14px; background:var(--panel); }
    td.post { min-width:280px; white-space:pre-wrap; }
    .status { font-weight:700; }
    .status-published { color:#63dba7; }
    .status-failed { color:#ff7b7b; }
    .status-dry_run { color:#efc66a; }
    .status-pending { color:#75aef8; }
    .log-error { color:#ff7b7b; }
    .log-warn { color:#efc66a; }
    .log-info { color:#eef2f7; }
    @media(max-width:800px) { .panels { grid-template-columns:1fr; } }
  </style>
</head>
<body><main>
  <h1>X Korea Evergreen Autopost</h1>
  <div class="grid" id="status"></div>
  <div class="panels">
    <section class="panel"><h2>Riwayat Post</h2><table><thead><tr><th>Waktu</th><th>Slot</th><th>Status</th><th>Post</th><th>Tweet ID</th></tr></thead><tbody id="posts"></tbody></table></section>
    <section class="panel"><h2>Log</h2><table><thead><tr><th>Waktu</th><th>Level</th><th>Pesan</th></tr></thead><tbody id="logs"></tbody></table></section>
  </div>
</main>
<script>
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
async function loadJson(path) { const response = await fetch(path); if (!response.ok) throw new Error(response.statusText); return response.json(); }
async function refresh() {
  const [status, posts, logs] = await Promise.all([loadJson("/api/status"), loadJson("/api/posts?limit=100"), loadJson("/api/logs?limit=200")]);
  document.querySelector("#status").innerHTML = Object.entries(status).map(([key,value]) => '<div class="card"><div class="label">'+escapeHtml(key)+'</div><div class="value">'+escapeHtml(value)+'</div></div>').join("");
  document.querySelector("#posts").innerHTML = posts.map(post => '<tr><td>'+escapeHtml(post.created_at)+'</td><td>'+escapeHtml(post.slot)+'</td><td class="status status-'+escapeHtml(post.status)+'">'+escapeHtml(post.status)+'</td><td class="post">'+escapeHtml(post.post_text)+'</td><td>'+escapeHtml(post.tweet_id || "-")+'</td></tr>').join("");
  document.querySelector("#logs").innerHTML = logs.map(log => '<tr class="log-'+escapeHtml(log.level)+'"><td>'+escapeHtml(log.created_at)+'</td><td>'+escapeHtml(log.level)+'</td><td>'+escapeHtml(log.message)+'</td></tr>').join("");
}
refresh().catch(error => { document.querySelector("#status").textContent = "Gagal memuat dashboard: "+error.message; });
setInterval(refresh, 5000);
</script></body></html>`);
  });

  server.on("error", (error) => {
    console.error(`Dashboard gagal: ${error.message}`);
  });
  const onListening = () => {
    const address = server.address();
    const actualPort = typeof address === "object" && address ? address.port : port;
    console.log(`Dashboard aktif pada port ${actualPort}`);
  };
  if (host) server.listen(port, host, onListening);
  else server.listen(port, onListening);
  return server;
}

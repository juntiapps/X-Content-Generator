import http from "node:http";
import crypto from "node:crypto";

const PAGE_SIZE = 20;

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

function getRequestedPage(url) {
  const value = url.searchParams.get("page");
  if (value === null) return 1;
  if (!/^\d+$/.test(value)) return null;

  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : null;
}

function getPageInfo(db, table, requestedPage) {
  const total = Number(db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total);
  const totalPages = Math.ceil(total / PAGE_SIZE);
  const page = Math.min(requestedPage, Math.max(totalPages, 1));
  return {
    page,
    pageSize: PAGE_SIZE,
    total,
    totalPages,
    offset: (page - 1) * PAGE_SIZE
  };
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
    const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);

    if (request.method === "GET" && url.pathname === "/") {
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store"
      });
      response.end("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>OK</title></head><body>Application is running.</body></html>");
      return;
    }

    if (!isDashboardAuthorized(request.headers.authorization, username, password)) {
      response.writeHead(401, {
        "WWW-Authenticate": 'Basic realm="X Korea Autopost Dashboard"',
        "Cache-Control": "no-store"
      });
      response.end("Authentication required");
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/status") {
      json(response, 200, getStatus());
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/posts") {
      const requestedPage = getRequestedPage(url);
      if (requestedPage === null) {
        json(response, 400, { error: "Parameter page harus berupa bilangan bulat positif." });
        return;
      }
      const pagination = getPageInfo(db, "posts", requestedPage);
      const posts = db.prepare(`
        SELECT id, slot, day_of_week, topic_summary, post_text, tweet_id, status, created_at, updated_at
        FROM posts
        ORDER BY id DESC
        LIMIT ?
        OFFSET ?
      `).all(pagination.pageSize, pagination.offset);
      json(response, 200, {
        items: posts.map((post) => ({
          ...post,
          created_at: formatDashboardTime(post.created_at),
          updated_at: formatDashboardTime(post.updated_at)
        })),
        page: pagination.page,
        pageSize: pagination.pageSize,
        total: pagination.total,
        totalPages: pagination.totalPages
      });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/logs") {
      const requestedPage = getRequestedPage(url);
      if (requestedPage === null) {
        json(response, 400, { error: "Parameter page harus berupa bilangan bulat positif." });
        return;
      }
      const pagination = getPageInfo(db, "app_logs", requestedPage);
      const logs = db.prepare(`
        SELECT id, level, message, created_at
        FROM app_logs
        ORDER BY id DESC
        LIMIT ?
        OFFSET ?
      `).all(pagination.pageSize, pagination.offset);
      json(response, 200, {
        items: logs.map((log) => ({
          ...log,
          created_at: formatDashboardTime(log.created_at)
        })),
        page: pagination.page,
        pageSize: pagination.pageSize,
        total: pagination.total,
        totalPages: pagination.totalPages
      });
      return;
    }

    if (request.method !== "GET" || url.pathname !== "/dashboard") {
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
    :root { color-scheme:dark; --bg:#101318; --panel:#191d24; --line:#303744; --text:#eef2f7; --muted:#9da8b8; --accent:#75aef8; }
    * { box-sizing:border-box; }
    body { margin:0; background:var(--bg); color:var(--text); font:14px/1.5 system-ui,sans-serif; }
    main { max-width:1200px; margin:auto; padding:16px; }
    h1 { margin:0 0 16px; font-size:22px; }
    h2 { margin:0 0 12px; font-size:18px; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:10px; margin-bottom:16px; }
    .card,.panel { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:12px; }
    .label,.record-label { color:var(--muted); font-size:11px; text-transform:uppercase; letter-spacing:.04em; }
    .value { margin-top:4px; font-size:16px; overflow-wrap:anywhere; }
    .panels { display:grid; grid-template-columns:1fr; gap:14px; }
    .panel { min-width:0; }
    .record-list { display:grid; gap:10px; }
    .record-card { min-width:0; padding:12px; border:1px solid var(--line); border-radius:8px; overflow-wrap:anywhere; }
    .record-meta { display:flex; flex-wrap:wrap; align-items:center; gap:8px 12px; margin-bottom:8px; }
    .record-text { margin:8px 0; white-space:pre-wrap; overflow-wrap:anywhere; }
    .record-secondary { color:var(--muted); font-size:12px; }
    .table-scroll { display:none; }
    table { width:100%; border-collapse:collapse; }
    th,td { border-bottom:1px solid var(--line); padding:9px 8px; text-align:left; vertical-align:top; }
    th { color:var(--muted); position:sticky; top:-14px; background:var(--panel); }
    td.post { min-width:260px; white-space:pre-wrap; overflow-wrap:anywhere; }
    .status { font-weight:700; }
    .status-published { color:#63dba7; }
    .status-failed { color:#ff7b7b; }
    .status-dry_run { color:#efc66a; }
    .status-pending { color:#75aef8; }
    .log-error { color:#ff7b7b; }
    .log-warn { color:#efc66a; }
    .log-info { color:#eef2f7; }
    .pagination { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:12px; }
    .pagination button { min-height:40px; padding:8px 12px; border:1px solid var(--line); border-radius:7px; background:transparent; color:var(--text); font:inherit; cursor:pointer; }
    .pagination button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
    .pagination button:disabled { opacity:.45; cursor:not-allowed; }
    .page-info { color:var(--muted); text-align:center; font-size:12px; }
    .empty-state { color:var(--muted); padding:16px 8px; text-align:center; }
    .error { color:#ff7b7b; margin:0 0 12px; }
    @media (min-width:760px) {
      main { padding:24px; }
      h1 { font-size:24px; }
      .grid { gap:12px; margin-bottom:20px; }
      .card,.panel { padding:14px; }
      .panels { grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
      .record-list { display:none; }
      .table-scroll { display:block; overflow:auto; max-height:560px; }
      table { min-width:620px; }
      .pagination { justify-content:flex-end; }
      .page-info { min-width:155px; }
    }
  </style>
</head>
<body><main>
  <h1>X Korea Evergreen Autopost</h1>
  <div class="grid" id="status"></div>
  <p class="error" id="dashboard-error" role="alert"></p>
  <div class="panels">
    <section class="panel" aria-labelledby="posts-heading">
      <h2 id="posts-heading">Riwayat Post</h2>
      <div class="record-list" id="posts-cards" aria-live="polite"></div>
      <div class="table-scroll"><table><thead><tr><th>Waktu</th><th>Slot</th><th>Status</th><th>Post</th><th>Tweet ID</th></tr></thead><tbody id="posts"></tbody></table></div>
      <nav class="pagination" aria-label="Halaman riwayat post">
        <button type="button" data-section="posts" data-direction="-1" disabled>Sebelumnya</button>
        <span class="page-info" id="posts-page" aria-live="polite">Memuat...</span>
        <button type="button" data-section="posts" data-direction="1" disabled>Berikutnya</button>
      </nav>
    </section>
    <section class="panel" aria-labelledby="logs-heading">
      <h2 id="logs-heading">Log</h2>
      <div class="record-list" id="logs-cards" aria-live="polite"></div>
      <div class="table-scroll"><table><thead><tr><th>Waktu</th><th>Level</th><th>Pesan</th></tr></thead><tbody id="logs"></tbody></table></div>
      <nav class="pagination" aria-label="Halaman log">
        <button type="button" data-section="logs" data-direction="-1" disabled>Sebelumnya</button>
        <span class="page-info" id="logs-page" aria-live="polite">Memuat...</span>
        <button type="button" data-section="logs" data-direction="1" disabled>Berikutnya</button>
      </nav>
    </section>
  </div>
</main>
<script>
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
async function loadJson(path) { const response = await fetch(path); if (!response.ok) throw new Error(response.statusText); return response.json(); }
const pages = { posts: { page: 1, totalPages: 0, request: 0 }, logs: { page: 1, totalPages: 0, request: 0 } };
async function loadPage(section) {
  const state = pages[section];
  const request = ++state.request;
  const data = await loadJson("/api/"+section+"?page="+state.page);
  return request === state.request ? data : null;
}
function renderPagination(section, data) {
  const state = pages[section];
  state.page = data.page;
  state.totalPages = data.totalPages;
  document.querySelector("#"+section+"-page").textContent = data.totalPages
    ? "Halaman "+data.page+" dari "+data.totalPages+" · "+data.total+" data"
    : "Belum ada data";
  document.querySelectorAll('button[data-section="'+section+'"]').forEach(button => {
    const direction = Number(button.dataset.direction);
    button.disabled = direction < 0 ? data.page <= 1 : data.page >= data.totalPages;
  });
}
function renderPosts(data) {
  document.querySelector("#posts").innerHTML = data.items.map(post => '<tr><td>'+escapeHtml(post.created_at)+'</td><td>'+escapeHtml(post.slot)+'</td><td class="status status-'+escapeHtml(post.status)+'">'+escapeHtml(post.status)+'</td><td class="post">'+escapeHtml(post.post_text)+'</td><td>'+escapeHtml(post.tweet_id || "-")+'</td></tr>').join("");
  document.querySelector("#posts-cards").innerHTML = data.items.length
    ? data.items.map(post => '<article class="record-card"><div class="record-meta"><span>'+escapeHtml(post.created_at)+'</span><span>'+escapeHtml(post.slot)+'</span><span class="status status-'+escapeHtml(post.status)+'">'+escapeHtml(post.status)+'</span></div><div class="record-label">Post</div><div class="record-text">'+escapeHtml(post.post_text)+'</div><div class="record-secondary">Tweet ID: '+escapeHtml(post.tweet_id || "-")+'</div></article>').join("")
    : '<div class="empty-state">Belum ada riwayat post.</div>';
  renderPagination("posts", data);
}
function renderLogs(data) {
  document.querySelector("#logs").innerHTML = data.items.map(log => '<tr class="log-'+escapeHtml(log.level)+'"><td>'+escapeHtml(log.created_at)+'</td><td>'+escapeHtml(log.level)+'</td><td>'+escapeHtml(log.message)+'</td></tr>').join("");
  document.querySelector("#logs-cards").innerHTML = data.items.length
    ? data.items.map(log => '<article class="record-card log-'+escapeHtml(log.level)+'"><div class="record-meta"><span>'+escapeHtml(log.created_at)+'</span><strong>'+escapeHtml(log.level)+'</strong></div><div class="record-text">'+escapeHtml(log.message)+'</div></article>').join("")
    : '<div class="empty-state">Belum ada log.</div>';
  renderPagination("logs", data);
}
async function refresh() {
  const [status, posts, logs] = await Promise.all([loadJson("/api/status"), loadPage("posts"), loadPage("logs")]);
  document.querySelector("#status").innerHTML = Object.entries(status).map(([key,value]) => '<div class="card"><div class="label">'+escapeHtml(key)+'</div><div class="value">'+escapeHtml(value)+'</div></div>').join("");
  if (posts) renderPosts(posts);
  if (logs) renderLogs(logs);
  document.querySelector("#dashboard-error").textContent = "";
}
function showLoadError(error) { document.querySelector("#dashboard-error").textContent = "Gagal memuat dashboard: "+error.message; }
document.addEventListener("click", event => {
  const button = event.target.closest("button[data-section]");
  if (!button || button.disabled) return;
  const section = button.dataset.section;
  pages[section].page = Math.max(1, pages[section].page + Number(button.dataset.direction));
  refresh().catch(showLoadError);
});
refresh().catch(showLoadError);
setInterval(() => refresh().catch(showLoadError), 5000);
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

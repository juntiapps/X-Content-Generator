import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import cron from "node-cron";
import { openDatabase, insertPending, updatePostStatus, getRecentTopics, getPendingPosts, getRetryablePost, insertLog } from "./db.js";
import { generatePost } from "./deepseek.js";
import { validatePost } from "./validator.js";
import { publishTweet } from "./xClient.js";
import { startDashboard } from "./dashboard.js";

const SLOT_CONFIG = {
  pagi: { hour: "45 7", display: "Pagi" },
  siang: { hour: "45 12", display: "Siang" },
  malam: { hour: "15 20", display: "Malam" }
};

function env(name, fallback = "") {
  return process.env[name]?.trim() || fallback;
}

function createLogger(db) {
  return (level, message) => {
    const text = String(message);
    insertLog(db, level, text);
    if (level === "error") console.error(text);
    else if (level === "warn") console.warn(text);
    else console.log(text);
  };
}

function parseArgs(argv) {
  const args = { now: null, dryRun: false };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === "--now" && argv[i + 1]) args.now = argv[++i];
    if (argv[i] === "--dry-run") args.dryRun = true;
  }
  return args;
}

function getContext(slot) {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    timeZone: "Asia/Jakarta"
  });
  const dayOfWeek = formatter.format(now);
  const monthDay = new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "numeric",
    timeZone: "Asia/Jakarta"
  }).format(now);
  const dayNumber = Number(monthDay.split("/")[0]);
  const monthPeriod = dayNumber <= 10 ? "awal bulan" : dayNumber <= 20 ? "pertengahan bulan" : "akhir bulan";
  return { dayOfWeek, monthPeriod, slot };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function jitterDelay(maxMs) {
  if (maxMs <= 0) return 0;
  return crypto.randomInt(0, maxMs + 1);
}

async function generateValidatedPost(context, db) {
  const recentTopics = getRecentTopics(db, 20);
  let lastError = "unknown";
  let validationErrors = [];
  const log = createLogger(db);

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const generated = await generatePost({
        apiKey: env("DEEPSEEK_API_KEY"),
        ...context,
        recentTopics,
        validationErrors
      });
      const validation = validatePost(generated);
      if (!validation.valid) {
        lastError = validation.errors.join("; ");
        validationErrors = validation.errors;
        log("warn", `Validasi gagal (attempt ${attempt}/3): ${lastError}`);
        continue;
      }
      return generated;
    } catch (error) {
      lastError = error.message;
      log("error", `DeepSeek gagal (attempt ${attempt}/3): ${lastError}`);
      await sleep(1000 * attempt);
    }
  }
  throw new Error(`Generate gagal setelah 3 attempt: ${lastError}`);
}

export async function runSlot(slot, {
  db,
  dryRun,
  jitterMaxMs,
  generate = generateValidatedPost,
  publish = publishTweet
}) {
  const context = getContext(slot);
  const log = createLogger(db);
  let post = getRetryablePost(db, slot);
  let postId;

  if (post) {
    postId = post.id;
    log("info", `[${slot}] menggunakan ulang post ${post.id} berstatus ${post.status}`);
  } else {
    post = await generate(context, db);
    const pending = insertPending(db, {
      slot,
      dayOfWeek: context.dayOfWeek,
      topicSummary: post.topic_summary,
      postText: post.post_text
    });
    postId = pending.id;
  }

  const delay = jitterDelay(jitterMaxMs);
  log("info", `[${context.dayOfWeek}] Slot ${slot}: mempublikasikan dalam ${Math.round(delay / 1000)} detik`);
  await sleep(delay);

  try {
    const result = await publish({
      text: post.post_text,
      dryRun,
      credentials: {
        clientId: env("X_OAUTH2_CLIENT_ID"),
        clientSecret: env("X_OAUTH2_CLIENT_SECRET"),
        tokenPath: env("X_OAUTH2_TOKEN_PATH", "./data/x-oauth-tokens.json")
      }
    });
    updatePostStatus(db, postId, dryRun ? "dry_run" : "published", {
      tweetId: result.tweetId,
      topicSummary: post.topic_summary,
      postText: post.post_text
    });
    log("info", `[${slot}] sukses${result.tweetId ? ` tweet_id=${result.tweetId}` : " (DRY_RUN)"}`);
  } catch (error) {
    updatePostStatus(db, postId, "failed", {
      topicSummary: post.topic_summary,
      postText: post.post_text
    });
    log("error", `[${slot}] gagal publish: ${error.message}`);
  }
}

async function main() {
  const args = parseArgs(process.argv);
  const dryRun = args.dryRun || env("DRY_RUN", "true").toLowerCase() === "true";
  const databasePath = env("DATABASE_PATH", "./data/posts.sqlite");
  const jitterMaxMs = Number(env("JITTER_MAX_MS", "900000"));
  const db = openDatabase(databasePath);
  const log = createLogger(db);

  if (args.now) {
    if (!SLOT_CONFIG[args.now]) {
      console.error("Slot harus salah satu: pagi, siang, malam");
      process.exitCode = 1;
      db.close();
      return;
    }
    await runSlot(args.now, { db, dryRun, jitterMaxMs: 0 });
    db.close();
    return;
  }

  for (const pending of getPendingPosts(db)) {
    try {
      const result = await publishTweet({
        text: pending.post_text,
        dryRun,
        credentials: {
          clientId: env("X_OAUTH2_CLIENT_ID"),
          clientSecret: env("X_OAUTH2_CLIENT_SECRET"),
          tokenPath: env("X_OAUTH2_TOKEN_PATH", "./data/x-oauth-tokens.json")
        }
      });
      updatePostStatus(db, pending.id, dryRun ? "dry_run" : "published", {
        tweetId: result.tweetId
      });
      log("info", `[recovery:${pending.slot}] pending dipublikasikan kembali`);
    } catch (error) {
      updatePostStatus(db, pending.id, "failed");
      log("error", `[recovery:${pending.slot}] pending gagal: ${error.message}`);
    }
  }

  const jobs = [
    ["45 7 * * *", "pagi"],
    ["45 12 * * *", "siang"],
    ["15 20 * * *", "malam"]
  ];

  for (const [schedule, slot] of jobs) {
    cron.schedule(schedule, () => {
      runSlot(slot, { db, dryRun, jitterMaxMs }).catch((error) => {
        log("error", `[${slot}] pipeline gagal: ${error.message}`);
      });
    }, { timezone: "Asia/Jakarta" });
  }

  const passengerPort = process.env.PORT?.trim();
  startDashboard({
    host: passengerPort ? undefined : env("DASHBOARD_HOST", "127.0.0.1"),
    port: Number(passengerPort || env("DASHBOARD_PORT", "8788")),
    username: env("DASHBOARD_USERNAME"),
    password: env("DASHBOARD_PASSWORD"),
    db,
    getStatus: () => {
      const counts = Object.fromEntries(
        db.prepare("SELECT status, COUNT(*) AS count FROM posts GROUP BY status").all()
          .map((row) => [row.status, row.count])
      );
      return {
        Scheduler: "aktif",
        DRY_RUN: dryRun ? "true" : "false",
        Database: databasePath,
        Published: counts.published ?? 0,
        Failed: counts.failed ?? 0,
        Pending: counts.pending ?? 0,
        DryRun: counts.dry_run ?? 0
      };
    }
  });

  log("info", `Scheduler aktif; DRY_RUN=${dryRun}; database=${databasePath}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

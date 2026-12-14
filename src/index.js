import cron from "node-cron";
import { openDatabase, updatePostStatus, getRecentTopics, getPendingPosts, insertLog } from "./db.js";
import { generatePost } from "./deepseek.js";
import { validatePost } from "./validator.js";
import { publishTweet } from "./xClient.js";
import { startDashboard } from "./dashboard.js";
import { runSlot as runScheduledSlot } from "./slotRunner.js";
import { createEmailNotifier } from "./emailNotifier.js";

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
  const dateParts = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Jakarta"
  }).formatToParts(now);
  const dateValues = Object.fromEntries(dateParts.map(({ type, value }) => [type, value]));
  const runDate = `${dateValues.year}-${dateValues.month}-${dateValues.day}`;
  const monthDay = new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "numeric",
    timeZone: "Asia/Jakarta"
  }).format(now);
  const dayNumber = Number(monthDay.split("/")[0]);
  const monthPeriod = dayNumber <= 10 ? "awal bulan" : dayNumber <= 20 ? "pertengahan bulan" : "akhir bulan";
  return { dayOfWeek, monthPeriod, slot, runDate };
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

function runSlot(slot, { db, dryRun, jitterMaxMs, notifyFailed }) {
  return runScheduledSlot(slot, {
    context: getContext(slot),
    db,
    dryRun,
    jitterMaxMs,
    generate: (context) => generateValidatedPost(context, db),
    publish: publishTweet,
    credentials: {
      clientId: env("X_OAUTH2_CLIENT_ID"),
      clientSecret: env("X_OAUTH2_CLIENT_SECRET"),
      tokenPath: env("X_OAUTH2_TOKEN_PATH", "./data/x-oauth-tokens.json")
    },
    log: createLogger(db),
    notifyFailed
  });
}

async function main() {
  const args = parseArgs(process.argv);
  const dryRun = args.dryRun || env("DRY_RUN", "true").toLowerCase() === "true";
  const databasePath = env("DATABASE_PATH", "./data/posts.sqlite");
  const jitterMaxMs = Number(env("JITTER_MAX_MS", "900000"));
  const db = openDatabase(databasePath);
  const log = createLogger(db);
  const emailNotifier = createEmailNotifier({
    host: env("SMTP_HOST"),
    port: env("SMTP_PORT", "587"),
    secure: env("SMTP_SECURE", "false"),
    user: env("SMTP_USER"),
    pass: env("SMTP_PASS"),
    from: env("EMAIL_FROM"),
    to: env("EMAIL_TO")
  });
  const notifyFailed = emailNotifier.notifyFailed;

  if (args.now) {
    if (!SLOT_CONFIG[args.now]) {
      console.error("Slot harus salah satu: pagi, siang, malam");
      process.exitCode = 1;
      db.close();
      return;
    }
    await runSlot(args.now, { db, dryRun, jitterMaxMs: 0, notifyFailed });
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
      if (!dryRun && notifyFailed) {
        try {
          await notifyFailed({
            slot: pending.slot,
            text: pending.post_text,
            error: error.message
          });
        } catch (notificationError) {
          log("warn", `[recovery:${pending.slot}] notif email gagal: ${notificationError.message}`);
        }
      }
    }
  }

  const jobs = [
    ["45 7 * * *", "pagi"],
    ["45 12 * * *", "siang"],
    ["15 20 * * *", "malam"]
  ];

  for (const [schedule, slot] of jobs) {
    cron.schedule(schedule, () => {
      runSlot(slot, { db, dryRun, jitterMaxMs, notifyFailed }).catch((error) => {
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

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

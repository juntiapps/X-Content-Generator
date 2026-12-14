import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, insertPending, updatePostStatus } from "../src/db.js";
import { runSlot } from "../src/slotRunner.js";

test("menggunakan ulang post non-published untuk slot yang sama tanpa generate", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-autopost-slot-"));
  const db = openDatabase(path.join(dir, "posts.sqlite"));
  const previous = insertPending(db, {
    slot: "pagi",
    dayOfWeek: "Senin",
    topicSummary: "Ringkasan lama",
    postText: "Teks post lama yang harus digunakan kembali"
  });
  updatePostStatus(db, previous.id, "failed");

  let generateCalls = 0;
  let publishedText;
  await runSlot("pagi", {
    context: { dayOfWeek: "Senin", runDate: "2026-12-14" },
    db,
    dryRun: false,
    jitterMaxMs: 0,
    generate: async () => {
      generateCalls += 1;
      throw new Error("Generate seharusnya tidak dipanggil");
    },
    publish: async ({ text }) => {
      publishedText = text;
      return { tweetId: "tweet-retry" };
    },
    credentials: {},
    log: () => {}
  });

  const saved = db.prepare("SELECT status, post_text, tweet_id FROM posts WHERE id = ?").get(previous.id);
  assert.equal(generateCalls, 0);
  assert.equal(publishedText, "Teks post lama yang harus digunakan kembali");
  assert.equal(saved.status, "published");
  assert.equal(saved.post_text, "Teks post lama yang harus digunakan kembali");
  assert.equal(saved.tweet_id, "tweet-retry");
  db.close();
});

test("mengubah status dry_run menjadi published setelah retry nyata berhasil", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-autopost-dry-run-retry-"));
  const db = openDatabase(path.join(dir, "posts.sqlite"));
  const previous = insertPending(db, {
    slot: "pagi",
    dayOfWeek: "Senin",
    topicSummary: "Ringkasan dry run",
    postText: "Teks post dry run yang dicoba ulang"
  });
  updatePostStatus(db, previous.id, "dry_run");

  await runSlot("pagi", {
    context: { dayOfWeek: "Selasa", runDate: "2026-12-14" },
    db,
    dryRun: false,
    jitterMaxMs: 0,
    generate: async () => {
      throw new Error("Generate seharusnya tidak dipanggil");
    },
    publish: async () => ({ tweetId: "tweet-retried" }),
    credentials: {},
    log: () => {}
  });

  const saved = db.prepare("SELECT status, tweet_id FROM posts WHERE id = ?").get(previous.id);
  assert.equal(saved.status, "published");
  assert.equal(saved.tweet_id, "tweet-retried");
  db.close();
});

test("mempertahankan status failed jika retry nyata gagal", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-autopost-failed-retry-"));
  const db = openDatabase(path.join(dir, "posts.sqlite"));
  const previous = insertPending(db, {
    slot: "siang",
    dayOfWeek: "Senin",
    topicSummary: "Ringkasan gagal",
    postText: "Teks post gagal yang dicoba ulang"
  });
  updatePostStatus(db, previous.id, "failed");

  await runSlot("siang", {
    context: { dayOfWeek: "Selasa", runDate: "2026-12-14" },
    db,
    dryRun: false,
    jitterMaxMs: 0,
    generate: async () => {
      throw new Error("Generate seharusnya tidak dipanggil");
    },
    publish: async () => {
      throw new Error("X unavailable");
    },
    credentials: {},
    log: () => {}
  });

  const saved = db.prepare("SELECT status FROM posts WHERE id = ?").get(previous.id);
  assert.equal(saved.status, "failed");
  db.close();
});

test("tidak mengirim notifikasi saat publish nyata berhasil", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-autopost-email-"));
  const db = openDatabase(path.join(dir, "posts.sqlite"));
  const notifications = [];

  await runSlot("siang", {
    context: { dayOfWeek: "Selasa", runDate: "2026-12-14" },
    db,
    dryRun: false,
    jitterMaxMs: 0,
    generate: async () => ({
      topic_summary: "Topik siang",
      post_text: "Post siang untuk pengujian"
    }),
    publish: async () => ({ tweetId: "tweet-siang" }),
    credentials: {},
    log: () => {},
    notifyFailed: async (payload) => notifications.push(payload)
  });

  assert.equal(notifications.length, 0);
  db.close();
});

test("hanya mengirim notifikasi saat publish nyata gagal", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-autopost-email-dry-"));
  const db = openDatabase(path.join(dir, "posts.sqlite"));
  let notifications = 0;

  await runSlot("malam", {
    context: { dayOfWeek: "Rabu", runDate: "2026-12-14" },
    db,
    dryRun: true,
    jitterMaxMs: 0,
    generate: async () => ({
      topic_summary: "Topik malam",
      post_text: "Post malam dry-run"
    }),
    publish: async () => ({ tweetId: "dry-run-tweet" }),
    credentials: {},
    log: () => {},
    notifyFailed: async () => notifications += 1
  });
  assert.equal(db.prepare("SELECT status FROM posts WHERE slot = 'malam'").get().status, "dry_run");

  await runSlot("pagi", {
    context: { dayOfWeek: "Kamis", runDate: "2026-12-14" },
    db,
    dryRun: false,
    jitterMaxMs: 0,
    generate: async () => ({
      topic_summary: "Topik pagi",
      post_text: "Post pagi gagal"
    }),
    publish: async () => {
      throw new Error("X unavailable");
    },
    credentials: {},
    log: () => {},
    notifyFailed: async () => notifications += 1
  });

  assert.equal(notifications, 1);
  assert.equal(db.prepare("SELECT status FROM posts WHERE slot = 'pagi'").get().status, "failed");
  db.close();
});

test("hanya satu proses yang menjalankan slot yang sama pada hari yang sama", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-autopost-slot-lock-"));
  const databasePath = path.join(dir, "posts.sqlite");
  const db = openDatabase(databasePath);
  const secondDb = openDatabase(databasePath);
  let generateCalls = 0;
  let publishCalls = 0;
  const options = {
    context: { dayOfWeek: "Senin", runDate: "2026-12-14" },
    db,
    dryRun: false,
    jitterMaxMs: 0,
    generate: async () => {
      generateCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return {
        topic_summary: `Topik pagi ${generateCalls}`,
        post_text: `Post pagi untuk pengujian ${generateCalls}`
      };
    },
    publish: async () => {
      publishCalls += 1;
      return { tweetId: "tweet-once" };
    },
    credentials: {},
    log: () => {}
  };

  await Promise.all([
    runSlot("pagi", options),
    runSlot("pagi", { ...options, db: secondDb })
  ]);

  assert.equal(generateCalls, 1);
  assert.equal(publishCalls, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM slot_runs").get().count, 1);

  await runSlot("pagi", {
    ...options,
    context: { ...options.context, runDate: "2026-12-15" }
  });
  assert.equal(generateCalls, 2);
  assert.equal(publishCalls, 2);

  db.close();
  secondDb.close();
});

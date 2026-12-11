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
    context: { dayOfWeek: "Senin" },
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

test("mengirim notifikasi publish hanya untuk publish nyata yang berhasil", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-autopost-email-"));
  const db = openDatabase(path.join(dir, "posts.sqlite"));
  const notifications = [];

  await runSlot("siang", {
    context: { dayOfWeek: "Selasa" },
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
    notifyPublished: async (payload) => {
      notifications.push(payload);
    }
  });

  assert.equal(notifications.length, 1);
  assert.deepEqual(notifications[0], {
    slot: "siang",
    text: "Post siang untuk pengujian",
    tweetId: "tweet-siang"
  });
  db.close();
});

test("tidak mengirim notifikasi saat dry-run atau publish gagal", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-autopost-email-dry-"));
  const db = openDatabase(path.join(dir, "posts.sqlite"));
  let notifications = 0;

  await runSlot("malam", {
    context: { dayOfWeek: "Rabu" },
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
    notifyPublished: async () => {
      notifications += 1;
    }
  });

  await runSlot("pagi", {
    context: { dayOfWeek: "Kamis" },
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
    notifyPublished: async () => {
      notifications += 1;
    }
  });

  assert.equal(notifications, 0);
  db.close();
});

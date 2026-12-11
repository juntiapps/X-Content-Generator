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

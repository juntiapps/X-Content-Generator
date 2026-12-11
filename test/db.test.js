import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { openDatabase, insertPending, updatePostStatus, getRecentTopics, getRetryablePost, contentHash, insertLog, getRecentLogs } from "../src/db.js";

test("menyimpan post dan mengambil riwayat topik", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-autopost-"));
  const db = openDatabase(path.join(dir, "posts.sqlite"));
  insertPending(db, {
    slot: "pagi",
    dayOfWeek: "Senin",
    topicSummary: "Rutinitas pagi",
    postText: "Post test yang cukup panjang untuk memastikan database mampu menyimpan teks dan topik dengan aman."
  });
  assert.deepEqual(getRecentTopics(db), ["Rutinitas pagi"]);
  assert.match(contentHash("Post"), /^[a-f0-9]{64}$/);
  insertLog(db, "info", "Scheduler aktif");
  assert.equal(getRecentLogs(db)[0].message, "Scheduler aktif");
  db.close();
});

test("mencari post retry terbaru hanya untuk slot yang sama dengan status failed atau dry_run", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-autopost-retry-"));
  const db = openDatabase(path.join(dir, "posts.sqlite"));
  const first = insertPending(db, {
    slot: "pagi",
    dayOfWeek: "Senin",
    topicSummary: "Post gagal lama",
    postText: "Teks post gagal lama"
  });
  updatePostStatus(db, first.id, "failed");
  db.prepare("UPDATE posts SET created_at = ? WHERE id = ?").run("2020-01-01T00:00:00.000Z", first.id);

  const newer = insertPending(db, {
    slot: "pagi",
    dayOfWeek: "Selasa",
    topicSummary: "Post dry run",
    postText: "Teks post dry run"
  });
  updatePostStatus(db, newer.id, "dry_run");

  const otherSlot = insertPending(db, {
    slot: "siang",
    dayOfWeek: "Selasa",
    topicSummary: "Post slot lain",
    postText: "Teks post slot lain"
  });
  updatePostStatus(db, otherSlot.id, "failed");

  const pending = insertPending(db, {
    slot: "pagi",
    dayOfWeek: "Selasa",
    topicSummary: "Post pending",
    postText: "Teks post pending"
  });

  assert.equal(getRetryablePost(db, "pagi").id, newer.id);
  assert.equal(getRetryablePost(db, "siang").id, otherSlot.id);
  assert.equal(getRetryablePost(db, "malam"), undefined);
  assert.notEqual(getRetryablePost(db, "pagi").id, pending.id);
  db.close();
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { openDatabase, insertPending, getRecentTopics, contentHash, insertLog, getRecentLogs } from "../src/db.js";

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

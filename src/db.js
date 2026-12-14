import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export function openDatabase(databasePath) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slot TEXT NOT NULL,
      day_of_week TEXT NOT NULL,
      topic_summary TEXT NOT NULL,
      post_text TEXT NOT NULL,
      content_hash TEXT,
      tweet_id TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS slot_runs (
      run_date TEXT NOT NULL,
      slot TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      PRIMARY KEY (run_date, slot)
    );
    CREATE INDEX IF NOT EXISTS idx_app_logs_created_at ON app_logs(created_at);
  `);

  try {
    db.exec("ALTER TABLE posts ADD COLUMN content_hash TEXT");
  } catch (error) {
    if (!String(error.message).includes("duplicate column name")) throw error;
  }

  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_content_hash ON posts(content_hash)");
  return db;
}

export function claimSlotRun(db, runDate, slot) {
  const now = new Date().toISOString();
  const result = db.prepare(`
    INSERT OR IGNORE INTO slot_runs (run_date, slot, status, started_at)
    VALUES (?, ?, 'running', ?)
  `).run(runDate, slot, now);
  return result.changes === 1;
}

export function finishSlotRun(db, runDate, slot, status) {
  db.prepare(`
    UPDATE slot_runs
    SET status = ?, finished_at = ?
    WHERE run_date = ? AND slot = ?
  `).run(status, new Date().toISOString(), runDate, slot);
}

export function contentHash(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

export function insertPending(db, { slot, dayOfWeek, topicSummary, postText }) {
  const now = new Date().toISOString();
  const hash = contentHash(postText);
  const result = db.prepare(`
    INSERT INTO posts
      (slot, day_of_week, topic_summary, post_text, content_hash, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(slot, dayOfWeek, topicSummary, postText, hash, now, now);
  return { id: Number(result.lastInsertRowid), hash };
}

export function updatePostStatus(db, id, status, fields = {}) {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE posts
    SET status = ?, tweet_id = COALESCE(?, tweet_id), topic_summary = COALESCE(?, topic_summary),
        post_text = COALESCE(?, post_text), updated_at = ?
    WHERE id = ?
  `).run(status, fields.tweetId ?? null, fields.topicSummary ?? null, fields.postText ?? null, now, id);
}

export function getRecentTopics(db, limit = 20) {
  return db.prepare(`
    SELECT topic_summary
    FROM posts
    WHERE topic_summary != ''
    ORDER BY id DESC
    LIMIT ?
  `).all(limit).map((row) => row.topic_summary);
}

export function getPendingPosts(db) {
  return db.prepare(`
    SELECT *
    FROM posts
    WHERE status = 'pending'
      AND created_at >= ?
    ORDER BY id ASC
  `).all(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
}

export function getRetryablePost(db, slot) {
  return db.prepare(`
    SELECT *
    FROM posts
    WHERE slot = ?
      AND status IN ('failed', 'dry_run')
    ORDER BY id DESC
    LIMIT 1
  `).get(slot);
}

export function insertLog(db, level, message) {
  db.prepare(`
    INSERT INTO app_logs (level, message, created_at)
    VALUES (?, ?, ?)
  `).run(level, message, new Date().toISOString());
}

export function getRecentPosts(db, limit = 100) {
  return db.prepare(`
    SELECT id, slot, day_of_week, topic_summary, post_text, tweet_id, status, created_at, updated_at
    FROM posts
    ORDER BY id DESC
    LIMIT ?
  `).all(limit);
}

export function getRecentLogs(db, limit = 200) {
  return db.prepare(`
    SELECT id, level, message, created_at
    FROM app_logs
    ORDER BY id DESC
    LIMIT ?
  `).all(limit);
}

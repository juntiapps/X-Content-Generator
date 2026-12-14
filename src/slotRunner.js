import crypto from "node:crypto";
import {
  claimSlotRun,
  finishSlotRun,
  insertPending,
  updatePostStatus,
  getRetryablePost
} from "./db.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function jitterDelay(maxMs) {
  if (maxMs <= 0) return 0;
  return crypto.randomInt(0, maxMs + 1);
}

export async function runSlot(slot, {
  context,
  db,
  dryRun,
  jitterMaxMs,
  generate,
  publish,
  credentials,
  log,
  notifyFailed
}) {
  if (!claimSlotRun(db, context.runDate, slot)) {
    log("info", `[${slot}] slot ${context.runDate} sudah dijalankan; duplikasi dilewati`);
    return;
  }

  let runStatus = "failed";
  try {
    let post = getRetryablePost(db, slot);
    let postId;

    if (post) {
      postId = post.id;
      log("info", `[${slot}] menggunakan ulang post ${post.id} berstatus ${post.status}`);
    } else {
      post = await generate(context);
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
        credentials
      });
      updatePostStatus(db, postId, dryRun ? "dry_run" : "published", {
        tweetId: result.tweetId,
        topicSummary: post.topic_summary,
        postText: post.post_text
      });
      runStatus = dryRun ? "dry_run" : "published";
      log("info", `[${slot}] sukses${result.tweetId ? ` tweet_id=${result.tweetId}` : " (DRY_RUN)"}`);
    } catch (error) {
      updatePostStatus(db, postId, "failed", {
        topicSummary: post.topic_summary,
        postText: post.post_text
      });
      log("error", `[${slot}] gagal publish: ${error.message}`);
      if (!dryRun && notifyFailed) {
        try {
          await notifyFailed({
            slot,
            text: post.post_text,
            error: error.message
          });
        } catch (notificationError) {
          log("warn", `[${slot}] notif email gagal: ${notificationError.message}`);
        }
      }
    }
  } finally {
    finishSlotRun(db, context.runDate, slot, runStatus);
  }
}

import test from "node:test";
import assert from "node:assert/strict";
import { createEmailNotifier, escapeHtml } from "../src/emailNotifier.js";

test("mengirim email publish dengan teks, tweet ID, dan URL", async () => {
  let transportOptions;
  let mailOptions;
  const notifier = createEmailNotifier({
    host: "smtp.example.com",
    port: "587",
    secure: "false",
    user: "sender",
    pass: "secret",
    from: "sender@example.com",
    to: "owner@example.com"
  }, (options) => {
    transportOptions = options;
    return {
      async sendMail(options) {
        mailOptions = options;
        return { messageId: "message-123" };
      }
    };
  });

  const result = await notifier.notifyPublished({
    slot: "pagi",
    text: "Contoh <post>",
    tweetId: "tweet-123"
  });

  assert.equal(result.sent, true);
  assert.equal(result.messageId, "message-123");
  assert.equal(transportOptions.host, "smtp.example.com");
  assert.deepEqual(transportOptions.auth, { user: "sender", pass: "secret" });
  assert.match(mailOptions.subject, /slot pagi/);
  assert.match(mailOptions.text, /tweet-123/);
  assert.match(mailOptions.html, /Contoh &lt;post&gt;/);
});

test("melewati pengiriman jika konfigurasi wajib belum lengkap", async () => {
  const notifier = createEmailNotifier({
    host: "",
    from: "",
    to: ""
  });

  const result = await notifier.notifyPublished({
    slot: "siang",
    text: "Post",
    tweetId: "tweet-456"
  });

  assert.deepEqual(result, { sent: false, reason: "not-configured" });
});

test("escapeHtml mengamankan karakter HTML", () => {
  assert.equal(escapeHtml(`a & <b> "c"`), "a &amp; &lt;b&gt; &quot;c&quot;");
});

test("meneruskan kegagalan pengiriman SMTP", async () => {
  const notifier = createEmailNotifier({
    host: "smtp.example.com",
    port: "587",
    secure: "false",
    from: "sender@example.com",
    to: "owner@example.com"
  }, () => ({
    async sendMail() {
      throw new Error("SMTP unavailable");
    }
  }));

  await assert.rejects(
    notifier.notifyPublished({
      slot: "malam",
      text: "Post",
      tweetId: "tweet-failed"
    }),
    /SMTP unavailable/
  );
});

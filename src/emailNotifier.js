import nodemailer from "nodemailer";

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function createEmailNotifier(config, transportFactory = nodemailer.createTransport) {
  const host = String(config.host ?? "").trim();
  const from = String(config.from ?? "").trim();
  const to = String(config.to ?? "").trim();

  if (!host || !from || !to) {
    return {
      async notifyPublished() {
        return { sent: false, reason: "not-configured" };
      }
    };
  }

  const port = Number(config.port || 587);
  const secure = String(config.secure ?? "").toLowerCase() === "true";
  const user = String(config.user ?? "").trim();
  const pass = String(config.pass ?? "").trim();
  const transport = transportFactory({
    host,
    port,
    secure,
    ...(user && pass ? { auth: { user, pass } } : {})
  });

  return {
    async notifyPublished({ slot, text, tweetId }) {
      const safeText = escapeHtml(text);
      const postUrl = tweetId ? `https://x.com/i/web/status/${encodeURIComponent(tweetId)}` : "";
      const subject = `[X Autopost] Publish berhasil - slot ${slot}`;
      const html = [
        "<p>Post berhasil dipublikasikan ke X.</p>",
        `<p><strong>Slot:</strong> ${escapeHtml(slot)}</p>`,
        `<p><strong>Tweet ID:</strong> ${escapeHtml(tweetId || "-")}</p>`,
        tweetId ? `<p><a href="${postUrl}">Lihat post di X</a></p>` : "",
        `<blockquote>${safeText}</blockquote>`
      ].join("");

      const result = await transport.sendMail({
        from,
        to,
        subject,
        text: [
          "Post berhasil dipublikasikan ke X.",
          `Slot: ${slot}`,
          `Tweet ID: ${tweetId || "-"}`,
          postUrl ? `URL: ${postUrl}` : "",
          "",
          text
        ].filter((line) => line !== "").join("\n"),
        html
      });

      return { sent: true, messageId: result.messageId };
    }
  };
}

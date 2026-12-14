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
      async notifyFailed() {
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
    async notifyFailed({ slot, text, error }) {
      const safeText = escapeHtml(text);
      const safeError = escapeHtml(error);
      const subject = `[X Autopost] Publish gagal - slot ${slot}`;
      const html = [
        "<p>Post gagal dipublikasikan ke X.</p>",
        `<p><strong>Slot:</strong> ${escapeHtml(slot)}</p>`,
        `<p><strong>Error:</strong> ${safeError}</p>`,
        `<blockquote>${safeText}</blockquote>`
      ].join("");

      const result = await transport.sendMail({
        from,
        to,
        subject,
        text: [
          "Post gagal dipublikasikan ke X.",
          `Slot: ${slot}`,
          `Error: ${error}`,
          "",
          text
        ].filter((line) => line !== "").join("\n"),
        html
      });

      return { sent: true, messageId: result.messageId };
    }
  };
}

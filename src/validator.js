const HANGUL_HANJA = /[\u1100-\u11FF\u3130-\u318F\uA960-\uA97F\uAC00-\uD7FF\u4E00-\u9FFF]/u;
const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+/i;
const CLICHE_PATTERN = /\b(tahukah kamu|fakta menarik|banyak orang|perlu diingat|pada akhirnya)\b/i;
const NEWS_PATTERN = /\b(hari ini|kemarin|besok|baru-baru ini|baru saja|breaking|terbaru)\b/i;

export function validatePost(post) {
  const errors = [];
  const text = typeof post?.post_text === "string" ? post.post_text.trim() : "";
  const topic = typeof post?.topic_summary === "string" ? post.topic_summary.trim() : "";

  if (!text) errors.push("post_text kosong");
  if (!topic) errors.push("topic_summary kosong");

  const length = Array.from(text).length;
  if (length < 110 || length > 235) {
    errors.push(`panjang post ${length}, harus 110-235 karakter`);
  }
  if (URL_PATTERN.test(text)) errors.push("post mengandung URL");
  if (HANGUL_HANJA.test(text)) errors.push("post mengandung Hangul atau Hanja");
  if (CLICHE_PATTERN.test(text)) errors.push("post mengandung frasa basi");
  if (NEWS_PATTERN.test(text)) errors.push("post mengandung frasa berita/waktu sempit");

  const hashtags = text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? [];
  if (hashtags.length > 1) errors.push("post memiliki lebih dari satu hashtag");

  return { valid: errors.length === 0, errors, length };
}

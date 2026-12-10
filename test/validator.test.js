import test from "node:test";
import assert from "node:assert/strict";
import { validatePost } from "../src/validator.js";

test("menerima post Latin yang valid", () => {
  const post = {
    topic_summary: "Budaya nongkrong Korea",
    post_text: "Di Korea, nongkrong dulu kadang bukan soal tempat paling keren, tapi soal berapa lama kita mau duduk dan mendengarkan teman bicara. Apakah nongkrongmu juga seperti itu?"
  };
  assert.equal(validatePost(post).valid, true);
});

test("menolak URL, Hangul, dan panjang tidak valid", () => {
  const post = {
    topic_summary: "Pengujian",
    post_text: "Di Seoul, budaya https://example.com ternyata asik. 한글"
  };
  const result = validatePost(post);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.includes("URL")));
  assert.ok(result.errors.some((error) => error.includes("Hangul")));
  assert.ok(result.errors.some((error) => error.includes("panjang")));
});

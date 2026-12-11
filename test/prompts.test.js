import test from "node:test";
import assert from "node:assert/strict";
import { SYSTEM_PROMPT, buildUserPrompt } from "../src/prompts.js";

test("prompt meminta post ringkas dengan target di bawah batas maksimum", () => {
  assert.match(SYSTEM_PROMPT, /Targetkan 150-180 karakter/);
  assert.match(SYSTEM_PROMPT, /maksimal dua kalimat/);
  assert.match(SYSTEM_PROMPT, /seperti ngobrol dengan teman/);
  assert.match(SYSTEM_PROMPT, /jangan terlalu baku, kaku/);
});

test("prompt retry menyertakan alasan validasi sebelumnya", () => {
  const prompt = JSON.parse(buildUserPrompt({
    dayOfWeek: "Rabu",
    monthPeriod: "awal bulan",
    slot: "malam",
    recentTopics: [],
    validationErrors: ["panjang post 293, harus 110-235 karakter", "post mengandung frasa basi"]
  }));

  assert.deepEqual(prompt.retryFeedback.previousAttemptErrors, [
    "panjang post 293, harus 110-235 karakter",
    "post mengandung frasa basi"
  ]);
  assert.match(prompt.retryFeedback.instruction, /Perbaiki semua masalah/);
});

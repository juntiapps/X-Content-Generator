import { SYSTEM_PROMPT, buildUserPrompt } from "./prompts.js";

export async function generatePost({ apiKey, dayOfWeek, monthPeriod, slot, recentTopics, validationErrors }) {
  if (!apiKey) throw new Error("DEEPSEEK_API_KEY belum disetel");

  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: "deepseek-flash",
      thinking: { type: "disabled" },
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: buildUserPrompt({ dayOfWeek, monthPeriod, slot, recentTopics, validationErrors })
        }
      ]
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`DeepSeek HTTP ${response.status}: ${body.slice(0, 500)}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("DeepSeek tidak mengembalikan content");

  try {
    return JSON.parse(content);
  } catch (error) {
    throw new Error(`DeepSeek mengembalikan JSON tidak valid: ${error.message}`);
  }
}

import "dotenv/config";
import { createPacedBackgroundBudget, reserveBackgroundSlot } from "./backgroundQuota.js";

export class ProviderUnavailable extends Error {
  constructor() { super("Gemini temporarily unavailable"); this.name = "ProviderUnavailable"; }
}
export class ProviderBlocked extends Error {
  constructor() { super("Gemini blocked content"); this.name = "ProviderBlocked"; }
}
export function isGeminiConfigured(env = process.env) {
  return (env.AI_PROVIDER || "gemini") === "gemini" && Boolean(env.GEMINI_API_KEY?.trim());
}

// Official Gemini Developer API: generateContent with an API-key header.
// Return only structured output; never expose the key, raw provider errors, or reasoning.
export function createGeminiClient({ key = process.env.GEMINI_API_KEY, model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  return async function generate(system, data, schema) {
    if (!key?.trim() || !/^[a-zA-Z0-9._-]+$/.test(model)) throw new ProviderUnavailable();
    const generationConfig = { responseMimeType: "application/json", responseJsonSchema: schema, maxOutputTokens: 256, temperature: 0.1 };
    if (/^gemini-3(?:[.-]|$)/.test(model)) generationConfig.thinkingConfig = { thinkingLevel: "MINIMAL" };
    let response, json;
    try {
      response = await fetchImpl("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: JSON.stringify(data) }] }], generationConfig }),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) throw new ProviderUnavailable();
      json = await response.json();
    } catch { throw new ProviderUnavailable(); }
    const candidate = json.candidates?.[0];
    if (json.promptFeedback?.blockReason || ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"].includes(candidate?.finishReason)) throw new ProviderBlocked();
    if (candidate?.finishReason && candidate.finishReason !== "STOP") throw new ProviderUnavailable();
    try {
      const text = candidate.content.parts.filter(part => !part.thought).map(part => part.text || "").join("");
      return JSON.parse(text);
    } catch { throw new ProviderUnavailable(); }
  };
}
export function configuredGenerator(options) { return isGeminiConfigured() ? createGeminiClient(options) : null; }
export const enumSchema = (key, values) => ({ type: "object", properties: { [key]: { type: "string", enum: values } }, required: [key], additionalProperties: false });


// Optional process-local preview budget. Unset means normal M6 automatic
// commentary/summary behavior; Ask and chat keep their real configured client.
export function createBackgroundGeminiBudget(limit = process.env.AI_AUTO_COMMENTARY_LIMIT, getGenerator = configuredGenerator) {
  const raw = typeof limit === "string" ? limit.trim() : limit;
  let remaining = raw == null || raw === "" ? Infinity : Number(raw);
  if (remaining !== Infinity && (!Number.isSafeInteger(remaining) || remaining < 0)) remaining = 0;
  return {
    available: () => remaining > 0 && Boolean(getGenerator()),
    claim: () => {
      if (remaining <= 0) return null;
      const generator = getGenerator();
      if (!generator) return null;
      if (Number.isFinite(remaining)) remaining--;
      return generator;
    }
  };
}
const backgroundBudget = createBackgroundGeminiBudget();
const productionSummary = createPacedBackgroundBudget({
  kind: "summary", intervalMs: 30 * 60_000, reserve: reserveBackgroundSlot, getGenerator: configuredGenerator
});
const productionCommentary = createPacedBackgroundBudget({
  kind: "commentary", intervalMs: 10 * 60_000, reserve: reserveBackgroundSlot, getGenerator: configuredGenerator
});
export const backgroundGeminiAvailable = () => process.env.NODE_ENV === "production" ? productionSummary.available() : backgroundBudget.available();
export const claimBackgroundGenerator = () => process.env.NODE_ENV === "production" ? productionSummary.claim() : backgroundBudget.claim();

// Optional commentary-only preview cap. Match number comes from the persisted
// simulator delivery and spans both innings. Older queued deliveries cannot
// reset it. The shared process budget below still covers all background AI;
// Ask/chat do not use either budget. Production never enables this preview cap.
export function createPerMatchCommentaryBudget(limit, shared) {
  const raw = typeof limit === "string" ? limit.trim() : limit;
  let cap = raw == null || raw === "" ? Infinity : Number(raw);
  if (cap !== Infinity && (!Number.isSafeInteger(cap) || cap < 0)) cap = 0;
  let matchNumber = null;
  let remaining = cap;
  function eligible(ball) {
    if (cap === Infinity) return true;
    const number = ball?.matchNumber;
    if (!Number.isSafeInteger(number) || number < 1) return false;
    if (matchNumber === null || number > matchNumber) {
      matchNumber = number;
      remaining = cap;
    }
    return number === matchNumber && remaining > 0;
  }
  return {
    available: ball => eligible(ball) && shared.available(),
    claim: ball => {
      if (!eligible(ball)) return null;
      const generator = shared.claim();
      if (generator && Number.isFinite(cap)) remaining--;
      return generator;
    }
  };
}
const commentaryBudget = createPerMatchCommentaryBudget(
  process.env.NODE_ENV === "production" ? "" : process.env.AI_AUTO_COMMENTARY_PER_MATCH_LIMIT,
  backgroundBudget
);
export const commentaryGeminiAvailable = ball => process.env.NODE_ENV === "production" ? productionCommentary.available() : commentaryBudget.available(ball);
export const claimCommentaryGenerator = ball => process.env.NODE_ENV === "production" ? productionCommentary.claim() : commentaryBudget.claim(ball);

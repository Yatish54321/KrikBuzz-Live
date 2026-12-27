import { backgroundGeminiAvailable, claimBackgroundGenerator } from "./gemini.js";
import { saveInningsSummary } from "./matchStore.js";

// Only committed simulator facts are permitted. No model-produced name or number is trusted.
export function inningsHighlightOptions(ball, persistedState) {
  const { scoreboard: score, battingTeam: team } = ball;
  const batting = Object.entries(persistedState.batterScores || {});
  const top = Math.max(0, ...batting.map(([, runs]) => runs));
  const leaders = batting.filter(([, runs]) => runs === top).map(([name]) => name).sort();
  const topNames = leaders.join(" and ");
  const scoreLines = [
    `${team} finished on ${score.runs}/${score.wickets} in ${score.overs} overs.`,
    `${score.overs} overs brought ${team} ${score.runs} runs for ${score.wickets} wickets.`
  ];
  const batterLines = top > 0 ? leaders.length === 1 ? [
    `${topNames} top-scored with ${top} runs.`, `${topNames} led the batting with ${top} runs.`
  ] : [
    `${topNames} shared the top score of ${top} runs each.`, `The leading batters were ${topNames}, with ${top} runs each.`
  ] : ["No runs were scored off the bat.", "The batting run tally recorded zero runs off the bat."];
  const finishLines = ball.result ? [`${ball.result}.`, `Final result: ${ball.result}.`] : ball.innings % 2 === 1 ? [
    `${team} set a target of ${score.runs + 1} at ${score.runRate} runs per over.`,
    `The chase target is ${score.runs + 1}; the innings run rate was ${score.runRate}.`
  ] : [`The innings run rate was ${score.runRate}.`, `${team} scored at ${score.runRate} runs per over.`];
  return { score: scoreLines, batter: batterLines, finish: finishLines };
}

const keys = ["score", "batter", "finish"];
export function prepareInningsSummary(ball, persistedState, available = backgroundGeminiAvailable()) {
  if (!ball.inningsComplete) return null;
  const options = inningsHighlightOptions(ball, persistedState);
  return { matchId: ball.matchId, sequence: ball.sequence, innings: ball.innings, matchNumber: ball.matchNumber,
    battingTeam: ball.battingTeam, highlights: keys.map(key => options[key][0]),
    mode: available ? "stored-data-fallback" : "stored-data-preview" };
}

export async function generateInningsSummary(ball, persistedState, generate) {
  const fallback = prepareInningsSummary(ball, persistedState, Boolean(generate));
  if (!fallback || !generate) return fallback;
  const options = inningsHighlightOptions(ball, persistedState);
  const schema = { type: "object", properties: Object.fromEntries(keys.map(key => [key, { type: "string", enum: options[key] }])), required: keys, additionalProperties: false };
  try {
    const result = await generate("Choose one exact highlight from each of the three supplied categories for this completed cricket innings. Return JSON; never alter any names, numbers, or words. Do not add or omit a category.", { permittedHighlights: options }, schema);
    if (!result || Object.keys(result).length !== 3 || !keys.every(key => options[key].includes(result[key]))) return fallback;
    return { ...fallback, highlights: keys.map(key => result[key]), mode: "gemini" };
  } catch { return fallback; }
}

// At most one summary request at a time; the already-persisted scorecard highlights
// remain usable even if the provider is unavailable, slow, overloaded or restarts.
export function createInningsSummaryQueue({ claim = claimBackgroundGenerator, persist = saveInningsSummary, maxPending = 4 } = {}) {
  let active = false;
  const pending = [];
  async function pump() {
    if (active) return;
    active = true;
    try {
      while (pending.length) {
        const { ball, state, broadcast } = pending.shift();
        try {
          const generate = claim();
          if (!generate) continue;
          const inningsSummary = await generateInningsSummary(ball, state, generate);
          if (inningsSummary?.mode !== "gemini") continue; // fallback already stored with final delivery
          await persist(ball.matchId, ball.sequence, inningsSummary);
          broadcast({ type: "innings-summary", matchId: ball.matchId, sequence: ball.sequence, inningsSummary });
        } catch { /* Never delay or retry the published ball. */ }
      }
    } finally { active = false; }
  }
  return function enqueue(ball, state, broadcast) {
    if (!ball.inningsSummary || ball.inningsSummary.mode === "stored-data-preview" || pending.length >= maxPending) return;
    pending.push({ ball, state, broadcast });
    queueMicrotask(pump);
  };
}
export const enqueueInningsSummary = createInningsSummaryQueue();

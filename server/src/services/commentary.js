import { claimCommentaryGenerator, enumSchema } from "./gemini.js";
import { saveCommentary } from "./matchStore.js";

// The model chooses one exact factual line. It cannot add a shot direction,
// bowling style, stadium, or any other detail absent from this synthetic feed.
export function commentaryOptions(ball) {
  const { batter, battingTeam, scoreboard, runs, extras, extraType, wicket, sequence } = ball;
  const score = battingTeam + " now " + scoreboard.runs + "/" + scoreboard.wickets;
  const total = ball.totalRuns;
  const outcome = wicket ? "Wicket: " + batter + " is out"
    : extraType ? total + " run" + (total === 1 ? "" : "s") + " from the " + extraType
    : runs === 0 ? "Dot ball for " + batter
    : runs === 4 ? batter + " scores four"
    : runs === 6 ? batter + " scores six"
    : batter + " scores " + runs + (runs === 1 ? " run" : " runs");
  return [
    outcome + "; " + score + ".",
    score + " after ball #" + sequence + ": " + outcome.toLowerCase().replace(batter.toLowerCase(), batter) + ".",
    outcome + " — " + battingTeam + " reach " + scoreboard.runs + "/" + scoreboard.wickets + "."
  ];
}
export async function generateCommentary(ball, generate) {
  const lines = commentaryOptions(ball);
  const fallback = { commentary: lines[0], commentaryMode: generate ? "stored-data-fallback" : "stored-data-preview" };
  if (!generate) return fallback;
  try {
    const result = await generate(
      "Select exactly one single-line cricket commentary from the supplied permitted lines. Base the choice only on this delivery. Do not add details or change any word, name, or number. Return JSON.",
      { delivery: ball, permittedLines: lines }, enumSchema("line", lines));
    if (!lines.includes(result?.line)) return fallback;
    return { commentary: result.line, commentaryMode: "gemini" };
  } catch { return fallback; }
}

// Bounded async worker: ball publication does not wait for AI. Overload
// retains a truthful local line, visibly labelled as a fallback.
export function createCommentaryQueue({ getGenerator = claimCommentaryGenerator, persist = saveCommentary, maxActive = 2, maxPending = 12 } = {}) {
  let active = 0;
  const pending = [];
  async function processJob({ ball, broadcast, generate }) {
    try {
      const result = await generateCommentary(ball, generate);
      await persist(ball.matchId, ball.sequence, result);
      broadcast({ type: "commentary", matchId: ball.matchId, sequence: ball.sequence, ...result });
    } catch { /* Ball is already persisted and delivered; never retry it here. */ }
  }
  function pump() {
    while (active < maxActive && pending.length) {
      active++;
      processJob(pending.shift()).finally(() => { active--; pump(); });
    }
  }
  return function enqueue(ball, broadcast) {
    const generate = getGenerator(ball);
    if (!generate) {
      // Another background task may reserve the last preview call between
      // preparing the published ball and enqueueing. Resolve its pending label.
      if (ball.commentaryMode === "awaiting-ai") {
        const result = { commentary: commentaryOptions(ball)[0], commentaryMode: "stored-data-preview" };
        Promise.resolve().then(() => persist(ball.matchId, ball.sequence, result))
          .then(() => broadcast({ type: "commentary", matchId: ball.matchId, sequence: ball.sequence, ...result })).catch(() => {});
      }
      return; // Preview commentary is already part of the delivery.
    }
    if (pending.length >= maxPending) {
      // Mark the recorded factual line as a fallback without making another provider call.
      const result = { commentary: commentaryOptions(ball)[0], commentaryMode: "stored-data-fallback" };
      Promise.resolve().then(() => persist(ball.matchId, ball.sequence, result))
        .then(() => broadcast({ type: "commentary", matchId: ball.matchId, sequence: ball.sequence, ...result })).catch(() => {});
      return;
    }
    pending.push({ ball, broadcast, generate });
    queueMicrotask(pump);
  };
}
export const enqueueCommentary = createCommentaryQueue();


import { nextSimulatedDelivery } from "./scenarioOutcomes.js";
import { getMatch, persistBall, refreshMatchState, getBallsSince } from "../services/matchStore.js";
import { commentaryOptions, enqueueCommentary } from "../services/commentary.js";
import { commentaryGeminiAvailable } from "../services/gemini.js";
import { prepareInningsSummary, enqueueInningsSummary } from "../services/inningsSummary.js";
import { enqueueWicketPush } from "../services/wicketPush.js";

import { withMatchLock } from "../services/matchLock.js";
import { settlePredictions } from "../services/predictions.js";
// A rolling restart can overlap one committed delivery. Recover only the
// database's already-committed data; never delete or regenerate its sequence.
export async function recoverCommittedDelivery(error, previousSequence, broadcast, refresh = refreshMatchState, read = getBallsSince) {
  if (error?.code !== 11000) throw error;
  const latest = await refresh();
  if (!Number.isSafeInteger(latest.sequence) || latest.sequence <= previousSequence) throw error;
  const missed = await read("demo", previousSequence, latest.sequence);
  if (missed.length !== latest.sequence - previousSequence || missed.some((b,i) => b.sequence !== previousSequence + i + 1)) throw error;
  for (const committed of missed) broadcast(committed);
  return null; // Retry on the next simulator tick; do not repeat side effects.
}
let busy = false;
export async function simulateOneBall(broadcast, manualOutcome = null) {
  if (busy) return null;
  busy = true;
  try { return await withMatchLock(async () => { const match = getMatch();
    const { ball, next } = nextSimulatedDelivery(match, manualOutcome);
    ball.source = manualOutcome ? "admin-recorded" : "simulator";
    ball.commentary = commentaryOptions(ball)[0];
    ball.commentaryMode = commentaryGeminiAvailable(ball) ? "awaiting-ai" : "stored-data-preview";
    if (ball.inningsComplete) ball.inningsSummary = prepareInningsSummary(ball, next);
    try { await persistBall(ball, next); }
    catch (error) { return recoverCommittedDelivery(error, match.sequence, broadcast); }
    broadcast(ball);
    if (ball.wicket) enqueueWicketPush(ball);
    if (ball.inningsSummary) enqueueInningsSummary(ball, next, broadcast);
    enqueueCommentary(ball, broadcast);
    if (await settlePredictions(ball)) broadcast({ type: "leaderboard", matchId: "demo" });
    return ball;
    });
  } finally { busy = false; }
}
export function startSimulator(broadcast, intervalMs = 2750) {
  const tick = () => simulateOneBall(broadcast).catch(err => console.error("Simulator:", err.message));
  tick();
  return setInterval(tick, intervalMs);
}



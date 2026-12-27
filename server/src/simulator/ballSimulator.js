import { nextSimulatedDelivery } from "./scenarioOutcomes.js";
import { getMatch, persistBall } from "../services/matchStore.js";
import { commentaryOptions, enqueueCommentary } from "../services/commentary.js";
import { commentaryGeminiAvailable } from "../services/gemini.js";
import { prepareInningsSummary, enqueueInningsSummary } from "../services/inningsSummary.js";
import { enqueueWicketPush } from "../services/wicketPush.js";

import { withMatchLock } from "../services/matchLock.js";
import { settlePredictions } from "../services/predictions.js";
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
    await persistBall(ball, next);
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



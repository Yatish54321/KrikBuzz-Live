import { test } from "node:test";
import assert from "node:assert/strict";
import { getMatch, persistBall } from "../src/services/matchStore.js";
import { nextDelivery } from "../src/services/score.js";
import { submitPrediction, predictionsFor, settlePredictions, leaderboard, pointsFor } from "../src/services/predictions.js";
import { withMatchLock } from "../src/services/matchLock.js";
const fan = { id: "fan-one", name: "Fan One" };
const other = { id: "fan-two", name: "Fan Two" };
async function deliver(outcome) {
  return withMatchLock(async () => {
    const { ball, next } = nextDelivery(getMatch(), outcome);
    await persistBall(ball, next);
    await settlePredictions(ball);
    return ball;
  });
}
test("one prediction per over; locks even on wide; extras counted; correct and adjacent points", async () => {
  const prediction = { innings: 1, over: 1, bucket: "6-10" };
  assert.equal((await submitPrediction(fan, prediction)).status, 201);
  assert.equal((await submitPrediction(fan, prediction)).status, 409);
  assert.equal((await submitPrediction(other, { ...prediction, bucket: "0-5" })).status, 201);
  const wide = await deliver({ runs: 0, extras: 1, extraType: "wide" });
  assert.equal(wide.over, 1);
  assert.equal((await submitPrediction({ id: "third", name: "Third fan" }, prediction)).status, 409);
  assert.deepEqual((await predictionsFor(fan.id)).window, { innings: 1, over: 2 });
  for (const runs of [1, 2, 4, 0, 1, 1]) await deliver({ runs, extras: 0 });
  const first = (await predictionsFor(fan.id)).predictions[0];
  assert.equal(first.actualRuns, 10); assert.equal(first.points, 10);
  assert.equal((await predictionsFor(other.id)).predictions[0].points, 3);
  assert.equal((await leaderboard())[0].points, 10);
  assert.equal(pointsFor("0-5", 11), 0);
  const second = { innings: 1, over: 2, bucket: "0-5" };
  const results = await Promise.all([submitPrediction(fan, second), submitPrediction(fan, second)]);
  assert.deepEqual(results.map(x=>x.status), [201,409]);
});

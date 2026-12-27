import { test } from "node:test";
import assert from "node:assert/strict";
import { initialScore, applyDelivery, runsBucket } from "../src/services/score.js";

test("legal balls only: 10/1 after 8 deliveries, 1.0 overs", () => {
  const deliveries = [
    { runs: 1, extras: 0 }, { runs: 0, extras: 1, extraType: "wide" },
    { runs: 4, extras: 0 }, { runs: 0, extras: 1, extraType: "no-ball" },
    { runs: 0, extras: 0, wicket: true }, { runs: 2, extras: 0 },
    { runs: 0, extras: 0 }, { runs: 1, extras: 0 }
  ];
  const score = deliveries.reduce(applyDelivery, initialScore());
  assert.deepEqual(score, { runs: 10, wickets: 1, legalBalls: 6, overs: "1.0", runRate: 10 });
  assert.equal(runsBucket(score.runs), "6-10");
});

import { initialMatch, nextDelivery } from "../src/services/score.js";
test("full T20 innings: no dismissed batter returns, no-ball free hit, chase and continuous sequence", () => {
  let m = initialMatch(), dismissed = new Set(), previous = 0, completed = 0, results = 0;
  for (let i = 0; i < 800; i++) {
    const outcome = i % 17 === 0 ? { runs: 0, extras: 1, extraType: "no-ball" }
      : i % 9 === 0 ? { runs: 0, extras: 0, wicket: true } : { runs: 1 + i % 3, extras: 0 };
    const { ball, next } = nextDelivery(m, outcome);
    if (next.innings !== m.innings) {
      completed++; dismissed.clear();
      if (next.innings % 2 === 0) assert.equal(next.target, m.scoreboard.runs + 1);
    }
    assert.equal(ball.sequence, ++previous);
    assert.ok(!dismissed.has(ball.batter), "dismissed batter returned");
    if (ball.wicket) dismissed.add(ball.batter);
    if (ball.freeHit) assert.equal(ball.wicket, false);
    assert.ok(next.scoreboard.legalBalls <= 120 && next.scoreboard.wickets <= 10);
    if (ball.result) results++;
    m = next;
  }
  assert.ok(completed >= 4 && results >= 2);
});

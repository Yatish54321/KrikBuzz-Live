import { test } from "node:test";
import assert from "node:assert/strict";
import { initialMatch } from "../src/services/score.js";
import { nextSimulatedDelivery, selectSimulatorDelivery } from "../src/simulator/scenarioOutcomes.js";

test("six full synthetic matches rotate strong India win, close contest and strong Australia win through actual scoring", () => {
  let match = initialMatch(), previous = 0, dismissed = new Set();
  const finals = [], innings = [], extraTypes = new Set();
  for (let i = 0; i < 2000 && finals.length < 6; i++) {
    const { ball, next } = nextSimulatedDelivery(match);
    if (ball.innings !== match.innings) dismissed = new Set();
    assert.equal(ball.sequence, ++previous);
    assert.ok(!dismissed.has(ball.batter));
    if (ball.wicket) dismissed.add(ball.batter);
    if (ball.freeHit) assert.equal(ball.wicket, false);
    if (ball.extraType) {
      assert.equal(ball.legal, false);
      extraTypes.add(ball.extraType);
    }
    assert.ok(next.scoreboard.legalBalls <= 120 && next.scoreboard.wickets <= 10);
    const baseline = ball.innings === match.innings ? match.scoreboard : { runs: 0, legalBalls: 0, wickets: 0 };
    assert.equal(next.scoreboard.runs, baseline.runs + ball.totalRuns);
    assert.equal(next.scoreboard.legalBalls, baseline.legalBalls + Number(ball.legal));
    assert.equal(next.scoreboard.wickets, baseline.wickets + Number(ball.wicket));
    if (ball.inningsComplete) innings.push([ball.scoreboard.runs, ball.scoreboard.wickets, ball.scoreboard.overs]);
    if (ball.result) finals.push(ball.result);
    // Simulate restoring the persisted state mid-match, with no process-local counters.
    match = JSON.parse(JSON.stringify(next));
  }
  const cycle = ["India won by 53 runs", "Australia won by 2 wickets", "Australia won by 8 wickets"];
  assert.deepEqual(finals, [...cycle, ...cycle]);
  assert.deepEqual(innings.slice(0,6), [[181,5,"20.0"],[128,6,"20.0"],[167,4,"20.0"],[169,8,"20.0"],[130,6,"20.0"],[131,2,"14.3"]]);
  assert.deepEqual([...extraTypes].sort(), ["no-ball", "wide"]);
  console.log("Scenario results:", JSON.stringify({finals,innings:innings.slice(0,6)}));
});

test("legacy match continues until its natural boundary; new profile starts on next match and manual overrides still work", () => {
  const old = { ...initialMatch(), matchNumber: 17, innings: 34, sequence: 3649,
    scoreboard: {runs: 136,wickets: 5,legalBalls: 100,overs:"16.4",runRate:8.16}, target:170 };
  assert.equal(selectSimulatorDelivery(old).scenarioStartMatch, null);
  const finished = { ...old, scoreboard: {...old.scoreboard,legalBalls:120,overs:"20.0"} };
  const {ball,next} = nextSimulatedDelivery(finished, {runs:6,extras:0});
  assert.equal(ball.matchNumber,18);
  assert.equal(ball.innings,35);
  assert.equal(ball.sequence,3650);
  assert.equal(ball.scoreboard.runs,6);
  assert.equal(next.simulatorScenarioStartMatch,18);
  assert.equal(next.matchStartSequence,3649);
  assert.equal(selectSimulatorDelivery(JSON.parse(JSON.stringify(next))).scenarioStartMatch,18);
});

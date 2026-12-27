export const BATTERS = [
  ["Rohit Sharma", "Shubman Gill", "Virat Kohli", "KL Rahul", "Hardik Pandya", "Ravindra Jadeja", "Axar Patel", "Kuldeep Yadav", "Jasprit Bumrah", "Mohammed Siraj", "Arshdeep Singh"],
  ["Travis Head", "Mitchell Marsh", "Steve Smith", "Glenn Maxwell", "Cameron Green", "Alex Carey", "Marcus Stoinis", "Pat Cummins", "Mitchell Starc", "Adam Zampa", "Josh Hazlewood"]
];
export function initialScore() {
  return { runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 };
}
export function applyDelivery(score, delivery) {
  const legal = delivery.extraType !== "wide" && delivery.extraType !== "no-ball";
  const runs = score.runs + delivery.runs + delivery.extras;
  const wickets = score.wickets + (delivery.wicket ? 1 : 0);
  const legalBalls = score.legalBalls + (legal ? 1 : 0);
  return {
    runs, wickets, legalBalls,
    overs: Math.floor(legalBalls / 6) + "." + (legalBalls % 6),
    runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0
  };
}
export function runsBucket(runs) { return runs <= 5 ? "0-5" : runs <= 10 ? "6-10" : "11+"; }

export function initialMatch() {
  return { id: "demo", title: "India vs Australia", status: "live", teams: ["India", "Australia"],
    innings: 1, matchNumber: 1, sequence: 0, battingTeam: "India", scoreboard: initialScore(),
    batterScores: {}, strikerIndex: 0, nonStrikerIndex: 1, nextBatterIndex: 2, freeHit: false,
    target: null, result: null, matchStartSequence: 0, lastOver: 0, overRuns: 0 };
}
function inningsOver(m) {
  return m.scoreboard.legalBalls >= 120 || m.scoreboard.wickets >= 10 ||
    (m.target != null && m.scoreboard.runs >= m.target);
}
export function nextDelivery(match, outcome) {
  const finished = inningsOver(match);
  const innings = match.innings + (finished ? 1 : 0);
  const second = innings % 2 === 0;
  const battingTeam = second ? "Australia" : "India";
  const batting = BATTERS[second ? 1 : 0];
  const target = finished ? (second ? match.scoreboard.runs + 1 : null) : match.target ?? null;
  const score = finished ? initialScore() : match.scoreboard;
  const batterScores = finished ? {} : { ...match.batterScores };
  let striker = finished ? 0 : match.strikerIndex;
  let nonStriker = finished ? 1 : match.nonStrikerIndex;
  let nextBatter = finished ? 2 : match.nextBatterIndex;
  const batter = batting[striker];
  const legal = outcome.extraType !== "wide" && outcome.extraType !== "no-ball";
  const freeHit = !finished && match.freeHit;
  const delivery = { ...outcome, wicket: Boolean(outcome.wicket && legal && !freeHit) };
  const scoreboard = applyDelivery(score, delivery);
  batterScores[batter] = (batterScores[batter] || 0) + delivery.runs;
  if (delivery.wicket) striker = nextBatter++;
  else if (delivery.runs % 2) [striker, nonStriker] = [nonStriker, striker];
  if (legal && scoreboard.legalBalls % 6 === 0) [striker, nonStriker] = [nonStriker, striker];
  const sequence = match.sequence + 1;
  const matchNumber = Math.ceil(innings / 2);
  let result = null;
  if (second && scoreboard.runs >= target) result = "Australia won by " + (10 - scoreboard.wickets) + " wickets";
  else if (second && (scoreboard.legalBalls >= 120 || scoreboard.wickets >= 10)) {
    const margin = target - 1 - scoreboard.runs;
    result = margin === 0 ? "Match tied" : "India won by " + margin + " runs";
  }
  const complete = scoreboard.wickets >= 10 || scoreboard.legalBalls >= 120 || result !== null;
  const over = Math.floor(score.legalBalls / 6) + 1;
  const overRuns = (!finished && match.lastOver === over ? (match.overRuns || 0) : 0) + delivery.runs + delivery.extras;
  const overComplete = complete || (legal && scoreboard.legalBalls % 6 === 0);
  const nextFreeHit = delivery.extraType === "no-ball" || (!legal && freeHit);
  const ball = {
    type: "ball", matchId: "demo", sequence, innings, matchNumber,
    over, overRuns, overComplete, inningsComplete: complete, ball: (score.legalBalls % 6) + 1,
    legal, runs: delivery.runs, extras: delivery.extras, extraType: delivery.extraType || null,
    totalRuns: delivery.runs + delivery.extras, wicket: delivery.wicket,
    batter, battingTeam, scoreboard, target, result, freeHit: Boolean(freeHit),
    striker: complete ? null : batting[striker], nonStriker: complete ? null : batting[nonStriker],
    timestamp: new Date().toISOString()
  };
  const next = { ...match, sequence, innings, matchNumber, battingTeam, scoreboard, batterScores,
    strikerIndex: striker, nonStrikerIndex: nonStriker, nextBatterIndex: nextBatter, target, result,
    matchStartSequence: finished && !second ? match.sequence : (match.matchStartSequence || 0), lastOver: over, overRuns, freeHit: Boolean(nextFreeHit), striker: ball.striker, nonStriker: ball.nonStriker };
  return { ball, next };
}



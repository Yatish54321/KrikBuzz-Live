import { nextDelivery } from "../services/score.js";

// Synthetic 20-over scripts: build every result by playing actual deliveries.
// W = attempted wicket; the scoring engine still applies free-hit rules.
// The three match profiles rotate after each completed match.
const matchProfiles = [
  [
    [
      "104101",
      "061410",
      "4101W1",
      "110404",
      "201011",
      "W10410",
      "141021",
      "114101",
      "210W11",
      "410201",
      "104101",
      "410102",
      "040W11",
      "110410",
      "141101",
      "104610",
      "114101",
      "41104W",
      "604101",
      "410641"
    ],
    [
      "102001",
      "100W41",
      "041001",
      "101201",
      "1W0410",
      "110201",
      "101040",
      "W11101",
      "201201",
      "410010",
      "101W10",
      "210041",
      "101201",
      "0104W1",
      "201011",
      "110410",
      "010W41",
      "101201",
      "410611",
      "104201"
    ]
  ],
  [
    [
      "104101",
      "010410",
      "210W11",
      "110404",
      "201011",
      "W10410",
      "141021",
      "114101",
      "210110",
      "410201",
      "104101",
      "410102",
      "040W11",
      "110410",
      "141101",
      "104610",
      "114101",
      "41104W",
      "604101",
      "410401"
    ],
    [
      "104101",
      "100W41",
      "441001",
      "1W1241",
      "110410",
      "11W401",
      "101440",
      "111141",
      "201241",
      "410010",
      "1W1W10",
      "210041",
      "101201",
      "W10411",
      "201011",
      "110410",
      "W10W41",
      "101201",
      "410611",
      "104646"
    ]
  ],
  [
    [
      "102001",
      "100W41",
      "041001",
      "101201",
      "1W0410",
      "110201",
      "101040",
      "W11101",
      "201201",
      "410010",
      "101W10",
      "210041",
      "101201",
      "0104W1",
      "201011",
      "110410",
      "010W41",
      "101201",
      "410611",
      "104201"
    ],
    [
      "104101",
      "061410",
      "410411",
      "110404",
      "201611",
      "410410",
      "141021",
      "114101",
      "210W11",
      "410201",
      "104101",
      "410102",
      "040W11",
      "110410",
      "141101",
      "104610",
      "114101",
      "41104W",
      "604101",
      "410641"
    ]
  ]
];
const legacyOutcomes = [
  { runs: 1, extras: 0 }, { runs: 0, extras: 1, extraType: "wide" },
  { runs: 4, extras: 0 }, { runs: 0, extras: 1, extraType: "no-ball" },
  { runs: 2, extras: 0 }, { runs: 0, extras: 0, wicket: true },
  { runs: 0, extras: 0 }, { runs: 1, extras: 0 },
  { runs: 6, extras: 0 }, { runs: 1, extras: 0 }, { runs: 0, extras: 0 },
  { runs: 2, extras: 0 }, { runs: 4, extras: 0 }, { runs: 1, extras: 0 }
];
const finishedInnings = match => match.scoreboard.legalBalls >= 120 || match.scoreboard.wickets >= 10 ||
  (match.target != null && match.scoreboard.runs >= match.target);

export function selectSimulatorDelivery(match) {
  const finished = finishedInnings(match);
  const innings = match.innings + (finished ? 1 : 0);
  const matchNumber = Math.ceil(innings / 2);
  const newMatch = finished && innings % 2 === 1;
  // Existing older matches keep their current stream until they finish. New
  // matches store the start number in the existing persisted next-state object,
  // so restarting does not change profiles halfway through a match.
  const priorStart = match.simulatorScenarioStartMatch;
  const scenarioStartMatch = Number.isSafeInteger(priorStart) && priorStart >= 1 && priorStart <= matchNumber
    ? priorStart : (match.sequence === 0 || newMatch ? matchNumber : null);
  if (scenarioStartMatch == null) return { outcome: legacyOutcomes[match.sequence % legacyOutcomes.length], scenarioStartMatch };
  const relativeDelivery = newMatch ? 0 : match.sequence - (match.matchStartSequence || 0);
  // Extras are indexed by delivery (not legal ball) so advancing the sequence
  // guarantees they cannot cause an endless illegal-delivery loop.
  if (relativeDelivery === 1 || relativeDelivery % 23 === 11)
    return { outcome: { runs: 0, extras: 1, extraType: "wide" }, scenarioStartMatch };
  if (relativeDelivery % 41 === 19)
    return { outcome: { runs: 0, extras: 1, extraType: "no-ball" }, scenarioStartMatch };
  const profile = matchProfiles[(matchNumber - scenarioStartMatch) % matchProfiles.length][(innings - 1) % 2];
  const legalBall = finished ? 0 : match.scoreboard.legalBalls;
  const planned = profile[Math.floor(legalBall / 6)][legalBall % 6];
  const outcome = planned === "W" ? { runs: 0, extras: 0, wicket: true } : { runs: Number(planned), extras: 0 };
  return { outcome, scenarioStartMatch };
}

export function nextSimulatedDelivery(match, manualOutcome = null) {
  const { outcome, scenarioStartMatch } = selectSimulatorDelivery(match);
  const { ball, next } = nextDelivery(match, manualOutcome ?? outcome);
  if (scenarioStartMatch != null) next.simulatorScenarioStartMatch = scenarioStartMatch;
  return { ball, next };
}

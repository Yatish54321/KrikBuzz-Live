// Client selects a bounded outcome, never the score, sequence or player.
const outcomes = new Map([
  ...[0, 1, 2, 3, 4, 6].map(runs => [String(runs), { runs, extras: 0 }]),
  ["wide", { runs: 0, extras: 1, extraType: "wide" }],
  ["no-ball", { runs: 0, extras: 1, extraType: "no-ball" }],
  ["wicket", { runs: 0, extras: 0, wicket: true }]
]);
export function parseManualDelivery(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 1 || typeof body.outcome !== "string") return null;
  const outcome = outcomes.get(body.outcome);
  return outcome ? { ...outcome } : null;
}

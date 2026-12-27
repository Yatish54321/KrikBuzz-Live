const CACHE_KEY = "cb-public-scorecard-v1";
const shortText = value => typeof value === "string" ? value.slice(0, 160) : "";
const finite = value => typeof value === "number" && Number.isFinite(value);

// Persist only public scoreboard facts. No token, profile, chat, predictions,
// API response body, ball history or user-entered text is copied.
export function publicScorecard(match) {
  const score = match?.scoreboard;
  if (!score || !Number.isSafeInteger(match.sequence) || match.sequence < 0 ||
      ![score.runs, score.wickets, score.legalBalls, score.runRate].every(finite)) return null;
  return {
    title: shortText(match.title), sequence: match.sequence,
    matchNumber: finite(match.matchNumber) ? match.matchNumber : 1,
    innings: finite(match.innings) ? match.innings : 1,
    battingTeam: shortText(match.battingTeam),
    scoreboard: { runs: score.runs, wickets: score.wickets, legalBalls: score.legalBalls,
      overs: shortText(String(score.overs ?? "")), runRate: score.runRate },
    target: finite(match.target) ? match.target : null, result: shortText(match.result),
    striker: shortText(match.striker), nonStriker: shortText(match.nonStriker)
  };
}
export function savePublicScorecard(match, storage = globalThis.localStorage, now = Date.now()) {
  const scorecard = publicScorecard(match);
  if (!scorecard) return;
  try { storage?.setItem(CACHE_KEY, JSON.stringify({ scorecard, savedAt: now })); } catch { /* optional offline convenience */ }
}
export function readPublicScorecard(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem(CACHE_KEY) || "null");
    const scorecard = publicScorecard(parsed?.scorecard);
    return scorecard && finite(parsed?.savedAt) ? { scorecard, savedAt: parsed.savedAt } : null;
  } catch { return null; }
}
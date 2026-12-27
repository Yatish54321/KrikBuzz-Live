import Prediction from "../models/Prediction.js";
import User from "../models/User.js";
import { getMatch, getBallsSince, storageMode } from "./matchStore.js";
import { runsBucket } from "./score.js";
import { withMatchLock } from "./matchLock.js";
export const BUCKETS = ["0-5", "6-10", "11+"];
let local = [];
export function nextPrediction(match) {
  const end = match.scoreboard.legalBalls >= 120 || match.scoreboard.wickets >= 10 || !!match.result;
  if (end || match.lastOver === 20) return { innings: match.innings + 1, over: 1 };
  return { innings: match.innings, over: (match.lastOver || 0) + 1 };
}
export function pointsFor(bucket, runs) {
  const distance = Math.abs(BUCKETS.indexOf(bucket) - BUCKETS.indexOf(runsBucket(runs)));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}
function mongo() { return storageMode() === "mongodb"; }
async function rowsFor(query) {
  if (mongo()) return Prediction.find(query).sort({ innings: -1, over: -1 }).lean();
  return local.filter(row => Object.entries(query).every(([k,v]) => row[k] === v)).sort((a,b) => b.innings-a.innings || b.over-a.over);
}
function publicRow({ innings, over, bucket, status, points, actualRuns }) {
  return { innings, over, bucket, status, points, actualRuns };
}
export async function submitPrediction(user, body) {
  if (user.role === "admin") return { status: 403, error: "Score operators cannot enter predictions" };
  return withMatchLock(async () => {
    const { innings, over, bucket } = body || {};
    if (!Number.isSafeInteger(innings) || innings < 1 || !Number.isSafeInteger(over) || over < 1 || over > 20 || !BUCKETS.includes(bucket)) return { status: 400, error: "Invalid innings, over or bucket" };
    const window = nextPrediction(getMatch());
    if (innings !== window.innings || over !== window.over) return { status: 409, error: "This over is locked or not available. Pick the next over." };
    const key = { matchId: "demo", userId: user.id, innings, over };
    if ((await rowsFor(key)).length) return { status: 409, error: "You already predicted this over" };
    const row = { ...key, name: user.name, bucket, status: "pending", points: 0 };
    try {
      if (mongo()) await Prediction.create(row);
      else local.push(row);
    } catch (err) { if (err.code === 11000) return { status: 409, error: "You already predicted this over" }; throw err; }
    return { status: 201, prediction: publicRow(row) };
  });
}
export async function predictionsFor(userId) {
  return { window: nextPrediction(getMatch()), predictions: (await rowsFor({ matchId: "demo", userId })).map(publicRow) };
}
export async function settlePredictions(ball) {
  if (!ball.overComplete) return false;
  const key = { matchId: "demo", innings: ball.innings, over: ball.over, status: "pending" };
  if (mongo()) {
    for (const bucket of BUCKETS) await Prediction.updateMany({ ...key, bucket }, { $set: { status: "scored", actualRuns: ball.overRuns, points: pointsFor(bucket, ball.overRuns) } });
    if (ball.inningsComplete) await Prediction.updateMany({ matchId: "demo", innings: ball.innings, over: { $gt: ball.over }, status: "pending" }, { $set: { status: "void", points: 0 } });
  } else {
    for (const row of local) if (row.innings === ball.innings && row.status === "pending") {
      if (row.over === ball.over) Object.assign(row, { status: "scored", actualRuns: ball.overRuns, points: pointsFor(row.bucket, ball.overRuns) });
      else if (ball.inningsComplete && row.over > ball.over) Object.assign(row, {status: "void", points: 0});
    }
  }
  return true;
}
export async function initPredictions() {
  if (!mongo()) return;
  await Prediction.init();
  if (await Prediction.exists({ status: "pending" })) {
    for (const ball of await getBallsSince("demo", 0)) if (ball.overComplete) await settlePredictions(ball);
  }
}
export async function leaderboard() {
  const totals = new Map();
  const rows = await rowsFor({ matchId: "demo", status: "scored" });
  // Exclude any legacy admin entries from the fan leaderboard without deleting history.
  const adminIds = mongo() ? new Set((await User.find({role:"admin"}).select("_id").lean()).map(row => String(row._id))) : new Set();
  for (const row of rows) {
    if (adminIds.has(row.userId)) continue;
    const entry = totals.get(row.userId) || { userId: row.userId, name: row.name, points: 0, predictions: 0 };
    entry.points += row.points; entry.predictions++; totals.set(row.userId, entry);
  }
  return [...totals.values()].sort((a,b) => b.points-a.points || a.name.localeCompare(b.name)).map((entry,i) => ({ rank:i+1,...entry }));
}

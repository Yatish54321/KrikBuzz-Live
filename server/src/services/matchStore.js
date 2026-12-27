import mongoose from "mongoose";
import Ball from "../models/Ball.js";
import { initialMatch } from "./score.js";

let state = initialMatch();
let memory = [];
let mode = "memory";

export async function connectMatchStore(uri) {
  if (!uri) {
    if (process.env.NODE_ENV === "production") throw new Error("MONGO_URI is required in production");
    console.log("Local preview: in-memory data (set MONGO_URI for persistent MongoDB)");
    return;
  }
  await mongoose.connect(uri, { dbName: "cricbuzz_live", serverSelectionTimeoutMS: 12000 });
  await Ball.init();
  const latest = await Ball.findOne({ matchId: "demo" }).sort({ sequence: -1 }).lean();
  if (latest) state = latest.state;
  mode = "mongodb";
  console.log("MongoDB ready (cricbuzz_live)");
}

export function storageMode() { return mode; }
export function getMatch() { return { ...state, storage: mode }; }
export async function getBallsSince(id, since, through = Infinity) {
  if (id !== "demo") return [];
  if (mode === "mongodb") {
    const seq = { $gt: since };
    if (Number.isFinite(through)) seq.$lte = through;
    const rows = await Ball.find({ matchId: id, sequence: seq }).sort({ sequence: 1 }).lean();
    return rows.map(row => row.event);
  }
  return memory.filter(event => event.sequence > since && event.sequence <= through);
}
export async function persistBall(event, next) {
  if (mode === "mongodb") await Ball.create({ matchId: event.matchId, sequence: event.sequence, event, state: next });
  else memory.push(event);
  state = next;
}

// Commentary enriches an already committed delivery; score and sequence never change.
export async function saveCommentary(matchId, sequence, { commentary, commentaryMode }) {
  if (mode === "mongodb") {
    await Ball.updateOne({matchId, sequence}, {$set:{"event.commentary":commentary,"event.commentaryMode":commentaryMode}});
  } else {
    const index = memory.findIndex(ball => ball.matchId === matchId && ball.sequence === sequence);
    if (index !== -1) memory[index] = {...memory[index], commentary, commentaryMode};
  }
}


export async function refreshMatchState() {
  if (mode !== "mongodb") return getMatch();
  const latest = await Ball.findOne({ matchId: "demo" }).sort({ sequence: -1 }).lean();
  if (latest && latest.sequence >= state.sequence) state = latest.state;
  return getMatch();
}

export async function saveInningsSummary(matchId, sequence, inningsSummary) {
  if (mode === "mongodb") {
    await Ball.updateOne({matchId, sequence}, {$set:{"event.inningsSummary":inningsSummary}});
  } else {
    const index = memory.findIndex(ball => ball.matchId === matchId && ball.sequence === sequence);
    if (index !== -1) memory[index] = {...memory[index], inningsSummary};
  }
}

export async function getRecentInningsSummaries(matchId, limit = 2) {
  if (matchId !== "demo") return [];
  const count = Math.max(1, Math.min(10, Number(limit) || 2));
  if (mode === "mongodb") {
    const rows = await Ball.find({ matchId, "event.inningsSummary": {$exists:true} }).sort({sequence:-1}).limit(count).lean();
    return rows.reverse().map(row => row.event.inningsSummary);
  }
  return memory.filter(ball => ball.matchId === matchId && ball.inningsSummary).slice(-count).map(ball => ball.inningsSummary);
}

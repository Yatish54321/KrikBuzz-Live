import { test } from "node:test";
import assert from "node:assert/strict";
import { savePublicScorecard, readPublicScorecard } from "../src/services/offlineScorecard.js";

test("offline snapshot saves only public score fields and an honest timestamp", () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  savePublicScorecard({
    title: "Demo", sequence: 7, matchNumber: 1, innings: 1, battingTeam: "India",
    scoreboard: { runs: 12, wickets: 1, legalBalls: 6, overs: "1.0", runRate: 12, secret: "nested-secret" },
    striker: "A", nonStriker: "B", session: { token: "private-token" }, chat: ["private-chat"], email: "private-email"
  }, storage, 123456);
  const snapshot = readPublicScorecard(storage);
  assert.equal(snapshot.scorecard.sequence, 7);
  assert.equal(snapshot.savedAt, 123456);
  assert.equal(snapshot.scorecard.scoreboard.runs, 12);
  assert.doesNotMatch([...data.values()].join(""), /private|nested-secret/);
});
test("corrupt or incomplete snapshots are ignored", () => {
  assert.equal(readPublicScorecard({ getItem: () => "not json" }), null);
  const data = new Map();
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  savePublicScorecard({ sequence: 2 }, storage);
  assert.equal(data.size, 0);
  assert.equal(readPublicScorecard(storage), null);
});
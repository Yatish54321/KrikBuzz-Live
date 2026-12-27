import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { WebSocket } from "ws";
import { createHub } from "../src/realtime/websocketHub.js";
const ball = sequence => ({ type: "ball", matchId: "demo", sequence });
test("replay precedes live delivery without duplicates during reconnect", async () => {
  const server = createServer();
  let release;
  let entered;
  const readEntered = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const { wss, broadcast } = createHub(server, async () => { entered(); await gate; return [3,4,5,6].map(ball); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const client = new WebSocket("ws://127.0.0.1:" + server.address().port + "/ws?matchId=demo&since=2");
  const received = [];
  const result = new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error("Timeout")), 3000); client.on("message", data => { received.push(JSON.parse(data).sequence); if (received.length === 4) { clearTimeout(timer); resolve(); } }); });
  try { await readEntered; broadcast(ball(6)); release(); await result; assert.deepEqual(received, [3,4,5,6]); } finally { client.close(); wss.close(); server.close(); }
});

import { WebSocketServer, WebSocket } from "ws";
import { getBallsSince } from "../services/matchStore.js";

function send(ws, event) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
}
export function createHub(server, readBalls = getBallsSince, available = () => true) {
  const clients = new Map();
  const wss = new WebSocketServer({ server, path: "/ws" });
  wss.on("connection", async (socket, req) => { if (!available()) { socket.close(1012, "Live relay reconnecting"); return; }
    const url = new URL(req.url, "http://localhost");
    const matchId = url.searchParams.get("matchId");
    const since = Number(url.searchParams.get("since") || "0");
    if (matchId !== "demo" || !Number.isSafeInteger(since) || since < 0) {
      socket.close(1008, "Invalid match or sequence"); return;
    }
    // Register before the async replay query, buffering all new arrivals.
    const client = { matchId, last: since, replaying: true, pending: [], sidePending: [] };
    clients.set(socket, client);
    socket.on("close", () => clients.delete(socket));
    socket.on("error", () => clients.delete(socket));
    try {
      const replay = await readBalls(matchId, since);
      if (!clients.has(socket)) return;
      for (const ball of replay.concat(client.pending).sort((a, b) => a.sequence - b.sequence)) {
        if (ball.sequence > client.last) { send(socket, ball); client.last = ball.sequence; }
      }
      client.pending = [];
      for (const event of client.sidePending) send(socket, event);
      client.sidePending = [];
      client.replaying = false;
    } catch {
      socket.close(1011, "Replay temporarily unavailable");
    }
  });
  function broadcast(ball) {
    if (ball.type !== "ball") {
      for (const [socket, client] of clients) {
        if (client.matchId !== ball.matchId) continue;
        if (!client.replaying) send(socket, ball);
        else client.sidePending.push(ball);
      }
      return;
    }
    for (const [socket, client] of clients) {
      if (client.matchId !== ball.matchId || ball.sequence <= client.last) continue;
      if (client.replaying) client.pending.push(ball);
      else { send(socket, ball); client.last = ball.sequence; }
    }
  }
  return { wss, broadcast };
}


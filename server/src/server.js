import "dotenv/config";
import { createServer } from "node:http";
import app from "./app.js";
import { connectMatchStore, getMatch, getBallsSince, refreshMatchState } from "./services/matchStore.js";
import { createHub } from "./realtime/websocketHub.js";
import { redisConfig, createRedisTransport, createRedisRelay, createOrderedFollower } from "./realtime/redisRelay.js";
import { initChat } from "./services/chat.js";
import { initPredictions } from "./services/predictions.js";
import { initAuth } from "./services/auth.js";
import { startSimulator, simulateOneBall } from "./simulator/ballSimulator.js";

const config = redisConfig();
await connectMatchStore(process.env.MONGO_URI);
// Only the writer can bootstrap admin and settle persisted predictions on startup.
if(config.role === "leader") { await initAuth(); await initPredictions(); await initChat(); }
const server = createServer(app);
let relay;
const hub = createHub(server, getBallsSince, () => !config.enabled || Boolean(relay?.ready()));
const { wss } = hub;
app.locals.simulatorRole = config.role;
if(config.enabled) {
  const unavailable = () => {
    // Redis is best-effort: reconnect causes ordered Mongo replay rather than a silent gap.
    for(const client of wss.clients) client.close(1012, "Live relay reconnecting");
  };
  const transport = await createRedisTransport(config.url,unavailable);
  const remote = config.role === "follower"
    ? createOrderedFollower({initialSequence:getMatch().sequence,readBalls:getBallsSince,refreshState:refreshMatchState,deliver:hub.broadcast})
    : async event => { if(event.type !== "ball") hub.broadcast(event); };
  try {
    relay=await createRedisRelay({transport,channel:config.channel,local:hub.broadcast,remote,onUnavailable:unavailable});
    if(config.role==="follower") await refreshMatchState();
  } catch {
    await transport.close();
    throw new Error("Redis subscription unavailable");
  }
}
const broadcast = relay?.broadcast || hub.broadcast;
app.locals.broadcast = broadcast;
app.locals.simulate = (outcome) => config.role === "leader" ? simulateOneBall(broadcast, outcome) : null;
const port = Number(process.env.PORT || 4000);
let timer;
server.listen(port, process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1", () => {
  console.log("KrikBuzz Live API: http://localhost:" + port + " (" + config.role + ")");
  if(config.role === "leader") timer = startSimulator(broadcast);
});
process.on("SIGTERM", async () => {
  clearInterval(timer);
  for (const client of wss.clients) client.close();
  await relay?.close();
  server.close();
});

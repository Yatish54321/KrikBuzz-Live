import express from "express";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { getMatch, getBallsSince, getRecentInningsSummaries } from "./services/matchStore.js";
import { signup, login } from "./services/auth.js";
import { requireAuth, requireAdmin } from "./middleware/auth.js";
import { authRateLimit } from "./middleware/authRateLimit.js";
import { submitPrediction, predictionsFor, leaderboard } from "./services/predictions.js";
import { createMessage, chatHistory, currentChatMatch, adminChatHistory, moderationMode } from "./services/chat.js";
import { askMatch } from "./services/ask.js";
import { askGuard } from "./middleware/askGuard.js";
import pushRoutes from "./services/pushRoutes.js";
import { parseManualDelivery } from "./services/manualDelivery.js";
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));
app.use((req,res,next) => {
  // The leader owns HTTP writes; followers scale reads and WebSocket fan-out.
  const requestPath = req.path.toLowerCase().replace(/\/+$/, "");
  const leaderWrite = (req.method === "POST" && (requestPath === "/api/auth/signup" || /^\/api\/matches\/[^/]+\/(predictions|chat|record-delivery)$/.test(requestPath))) ||
    (req.method === "GET" && /^\/api\/matches\/[^/]+\/simulate$/.test(requestPath));
  if (req.app.locals.simulatorRole === "follower" && (leaderWrite || (requestPath === "/api/push/subscriptions" && ["POST","DELETE"].includes(req.method)))) return res.status(503).json({error:"Route this write to the simulator leader"});
  next();
});
app.use("/api/push", pushRoutes);
app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.get("/api/matches", (_req, res) => res.json({ matches: [getMatch()] }));
app.get("/api/matches/:id/balls", async (req, res, next) => {
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  const since = Number(req.query.since ?? 0);
  if (!Number.isSafeInteger(since) || since < 0) return res.status(400).json({ error: "Invalid sequence" });
  try { res.json({ balls: await getBallsSince(req.params.id, since) }); } catch (err) { next(err); }
});
app.get("/api/matches/:id/innings-summaries", async (req, res, next) => {
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  try { res.json({ summaries: await getRecentInningsSummaries(req.params.id) }); } catch (err) { next(err); }
});
app.use("/api/auth", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
app.post("/api/auth/signup", authRateLimit(10), signup);
app.post("/api/auth/login", authRateLimit(10), login);
app.get("/api/auth/me", requireAuth, (req, res) => res.json({ user: req.user }));
app.get("/api/matches/:id/simulate", requireAuth, requireAdmin, async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  try {
    const ball = await req.app.locals.simulate();
    if (!ball) return res.status(409).json({ error: "Simulator busy, retry" });
    res.json({ ball });
  } catch (err) { next(err); }
});
// Preserve the original simulate contract; manual score entry is a separate POST.
app.post("/api/matches/:id/record-delivery", requireAuth, requireAdmin, async (req, res, next) => {
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  const outcome = parseManualDelivery(req.body);
  if (!outcome) return res.status(400).json({ error: "Select a valid delivery outcome" });
  try {
    const ball = await req.app.locals.simulate(outcome);
    if (!ball) return res.status(409).json({ error: "Simulator busy, retry" });
    res.status(201).json({ ball });
  } catch (err) { next(err); }
});
app.post("/api/matches/:id/predictions", requireAuth, async (req, res, next) => {
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  try {
    const outcome = await submitPrediction(req.user, req.body);
    res.status(outcome.status).json(outcome.error ? { error: outcome.error } : { prediction: outcome.prediction });
  } catch (err) { next(err); }
});
app.get("/api/matches/:id/predictions", requireAuth, async (req, res, next) => {
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  try { res.json(await predictionsFor(req.user.id)); } catch (err) { next(err); }
});
app.get("/api/matches/:id/leaderboard", async (req, res, next) => {
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  try { res.json({ leaderboard: await leaderboard() }); } catch (err) { next(err); }
});
app.get("/api/matches/:id/chat", async (req, res, next) => {
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  try {
    res.set("Cache-Control", "no-store");
    // Read one room only. Retry once if the match changes during MongoDB I/O.
    for (let attempt = 0; attempt < 2; attempt++) {
      const matchNumber = currentChatMatch();
      const messages = await chatHistory(matchNumber);
      if (currentChatMatch() === matchNumber) return res.json({ messages, matchNumber, moderation: moderationMode() });
    }
    res.status(409).json({ error: "A new match has started. Please try again." });
  } catch (err) { next(err); }
});
app.get("/api/matches/:id/chat-history", requireAuth, requireAdmin, async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  const matchNumber = typeof req.query.matchNumber === "string" && /^\d+$/.test(req.query.matchNumber) ? Number(req.query.matchNumber) : NaN;
  const page = req.query.page === undefined ? 1 : typeof req.query.page === "string" && /^\d+$/.test(req.query.page) ? Number(req.query.page) : NaN;
  try {
    const { status, error, ...history } = await adminChatHistory(matchNumber, page);
    res.status(status).json(error ? { error } : history);
  } catch (err) { next(err); }
});
app.post("/api/matches/:id/chat", requireAuth, async (req, res, next) => {
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  try {
    const outcome = await createMessage(req.user, req.body);
    if (outcome.message && currentChatMatch() === outcome.message.matchNumber) req.app.locals.broadcast?.({ type: "chat", matchId: "demo", matchNumber: outcome.message.matchNumber, message: outcome.message });
    res.status(outcome.status).json(outcome.error ? { error: outcome.error } : { message: outcome.message });
  } catch (err) { next(err); }
});
app.post("/api/matches/:id/ask", async (req,res,next) => {
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!question || question.length > 300) return res.status(400).json({error:"Enter a question of 1 to 300 characters"});
  // Use socket IP, not a caller-supplied X-Forwarded-For value.
  const permit = askGuard.acquire(req.socket.remoteAddress);
  if (!permit.release) return res.set("Retry-After", String(permit.retryAfter)).status(429).json({ error: permit.error });
  try { res.json(await askMatch(question)); } catch (err) { next(err); }
  finally { permit.release(); }
});
const clientDist = fileURLToPath(new URL("../../client/dist/", import.meta.url));
if (existsSync(join(clientDist, "index.html"))) {
  app.use(express.static(clientDist, { index: false, maxAge: 0 }));
  app.get(["/", "/signup", "/signin", "/login"], (_req, res) => {
    res.set("Cache-Control", "no-cache");
    res.sendFile(join(clientDist, "index.html"));
  });
}
app.use((_req, res) => res.status(404).json({ error: "Not found" }));
app.use((err, _req, res, _next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON" });
  if (err.type === "entity.too.large") return res.status(413).json({ error: "Request too large" });
  console.error(err.message); res.status(500).json({ error: "Internal server error" });
});
export default app;







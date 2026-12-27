# KrikBuzz Live — A Live Cricket Match Center with AI

A mobile-first, real-time T20 cricket experience with a looping **simulated** India vs Australia match (`demo`). Built with React/Vite, Node.js/Express, MongoDB/Mongoose, native WebSockets, JWT/bcrypt and Gemini.

**Live link:** pending deployment. The final public URL and incognito verification will be added after hosting.

## Setup

Requirements: Node.js 22.18+, npm, and MongoDB for persistent storage. A Gemini Developer API key enables AI features.

From the repository root, in two terminals:

```powershell
cd server
npm ci
Copy-Item .env.example .env
# Edit .env with your own configuration; do not overwrite an existing .env.
npm start
```

```powershell
cd client
npm ci
npm run dev
```

Open http://localhost:5174. Vite proxies REST and WebSocket traffic to port 4000.

For a production-style local build, from the root:

```powershell
npm ci --prefix client
npm run build --prefix client
npm ci --prefix server
npm start --prefix server
```

Open http://localhost:4000. Express serves the built app and API on one origin. The included `render.yaml` provides a deployment blueprint.

## Environment & test logins

Use [server/.env.example](server/.env.example); commit only the template, never actual credentials. Configure:
- `MONGO_URI`: authorized, dedicated MongoDB endpoint (database `cricbuzz_live`); required in production.
- `JWT_SECRET`: random secret of at least 32 characters.
- `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), `AI_PROVIDER=gemini`.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`: bootstrap the dedicated admin; never put its password in the repository.
- Optional: `REDIS_URL`, `REDIS_CHANNEL`, `SIMULATOR_ROLE`; `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.

**Fan:** use Sign up with a fresh test email/name and password. Role is assigned server-side.
**Admin:** sign in with the dedicated evaluator account configured in the deployment environment; credentials must be supplied privately with the submission, not committed. Hosted credentials are pending deployment. Guests can view live scores and rankings without login.

Local memory mode without MongoDB is for temporary demonstrations only. Local preview may bound automatic AI requests using `AI_AUTO_COMMENTARY_PER_MATCH_LIMIT`; production attempts every ball subject to provider capacity.

## Required API contract

| Method | Path | Request / result |
|---|---|---|
| GET | `/api/health` | `{"status":"ok"}` |
| POST | `/api/auth/signup` | `{email,password,name}`; token and user |
| POST | `/api/auth/login` | `{email,password}`; token and user |
| GET | `/api/matches` | matches |
| GET | `/api/matches/:id/balls?since=<sequence>` | `{balls:[...]}`, ascending sequence |
| WebSocket | `/ws?matchId=<id>&since=<sequence>` | JSON `{type:"ball",sequence:<integer>,...}`, ordered replay then live |
| POST | `/api/matches/:id/predictions` | `{innings,over,bucket}`, buckets `0-5`, `6-10`, `11+` |
| GET | `/api/matches/:id/leaderboard` | ranked fan predictions |
| POST | `/api/matches/:id/chat` | `{text}`, authenticated and moderated |
| POST | `/api/matches/:id/ask` | `{question}` → `{answer}` |
| GET | `/api/matches/:id/simulate` | admin only |

Bearer JWT for protected endpoints. Additional routes support auth verification, read-only chat history, innings summaries, manual admin deliveries and push subscriptions; the mandatory endpoints are unchanged.

## Feature status

| Requirement | Status |
|---|---|
| M1 Auth and roles | Implemented; local auth/role and persistent account checks pass |
| M2 Live feed/data model | Implemented; persisted sequenced deliveries, legal overs, wickets, run rate and three repeatable synthetic T20 scenarios |
| M3 Realtime and replay | Local 50-client test passed, p95 50 ms / max 57 ms (770 deliveries); ten clients recovered exact ordered replay. Hosted measurement pending |
| M4 Predictions/leaderboard | Implemented; one per fan per over, lock, 10/3/0 scoring, live ranking |
| M5 Fan chat | Implemented; 5 attempts/10 seconds per account, logical match rooms, actual local Gemini allow (HTTP 201) and abusive block (422) |
| M6 AI | Grounded asynchronous commentary, Ask and moderation implemented; real local provider checks pass. Sustained all-ball hosted quota still to verify |
| M7 Product quality | Responsive UI, loading, empty and error states; 320/390/768/1440 px and all five panels checked |
| G1 Redis Pub/Sub | Optional single-writer leader/follower implementation and isolated tests; combined hosted Redis + Atlas pending |
| G2 Innings summary | Three recorded-fact highlights, with asynchronous AI enrichment |
| Bonus: wicket push | Implemented opt-in, encrypted delivery/ownership/expiry tested with mocks; real device delivery pending |
| Bonus: offline scorecard | Built PWA public-shell/offline snapshot and browser tests pass locally |
| Bonus: voice Ask | Implemented optional browser speech-to-text with typed fallback and simulated test; real microphone pending |

## Tests

From root, run isolated tests with real Mongo/AI/Redis credentials disabled:

```powershell
$env:MONGO_URI=""; $env:GEMINI_API_KEY=""; $env:REDIS_URL=""
npm test --prefix server
node --test client/qa/offlineScorecard.test.mjs
npm run build --prefix client
node server/qa/production-smoke.mjs
```

For browser tests with the running local app and Chrome installed:

```powershell
node client/qa/scorecardFinal.mjs
node client/qa/authFit.mjs
```

The full isolated server regression passed **43/43**; offline unit tests **2/2**; production build passed. Browser tests use explicitly synthetic account/prediction fixtures only for UI verification; real local authenticated API evidence is separate. The actual 50-client and durable storage tests were local. See [architecture.md](architecture.md) for design and trade-offs and [server/redis-scaling.md](server/redis-scaling.md) for optional scaling.

## AI usage log

| Use | Tool / provider | Guardrails and verification |
|---|---|---|
| Development assistance | ChatGPT / Codex | Assisted architecture, code, tests, frontend iterations and documentation; local tests and rendered reviews checked results |
| Ball commentary | Gemini Developer API (`gemini-3.5-flash-lite`, configurable) | Structured choice from recorded ball facts in bounded background queue; factual fallback on failure, live score never waits |
| Ask the Match | Gemini Developer API | Classifies supported intent; deterministic server response from persisted match facts; unknown information refused, bounded request rate |
| Fan chat moderation | Gemini Developer API | Structured allow/block; per-account rate limit; abusive content returns 422, provider outage fails closed with 503; accepted messages saved and broadcast |
| Innings summaries | Gemini Developer API | Selects three validated recorded-fact highlights; stored factual fallback if provider unavailable |
| Voice input | Browser Speech Recognition API | Transcribes only when user opts in; user reviews question before pressing Ask |

No claim of unlimited AI quota. No raw API keys, private prompts, user messages or credentials belong in this repository. The actual production provider limits and hosted behavior must still be tested.

Stadium backdrop: [Trent Bridge at Night](https://commons.wikimedia.org/wiki/File:Trent_Bridge_at_Night.JPG), PaddyBriggs, public-domain photograph. Used as decorative imagery for a fictional simulation, not a match-location claim.

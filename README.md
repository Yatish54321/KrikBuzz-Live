# KrikBuzz Live — Live Cricket Match Center with AI

A responsive, real-time **simulated T20** India vs Australia match center. React/Vite, Node/Express, MongoDB, WebSockets, JWT/bcrypt and Gemini.

**Live demo:** deployment pending.

## Setup

Node.js 22.18+ and npm. From the repository root, open two terminals:

```powershell
cd server
npm ci
Copy-Item .env.example .env
# Configure .env before starting.
npm start
```

```powershell
cd client
npm ci
npm run dev
```

Open http://localhost:5174. API: localhost:4000. For deployment, use `render.yaml` or build with `npm ci --prefix client && npm run build --prefix client`, then `npm start --prefix server` after installing server dependencies.

## .env.example

Copy [server/.env.example](server/.env.example) to `server/.env`. Set `MONGO_URI`, a random `JWT_SECRET` (32+ characters), `GEMINI_API_KEY`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Default Gemini model: `gemini-3.5-flash-lite`. Optional Redis and VAPID configuration is in the template. Never commit real credentials.

## Test logins

- Fan: register using Sign up; role is enforced by the server.
- Guest: live scores and rankings are available without login.

### Demo Admin

The following credentials are intentionally shared for evaluator testing on a **disposable demo database only**. Do not reuse them for real accounts.

| Role | Email | Password |
|---|---|---|
| Admin | `admin@gmail.com` | `test@admin` |

For local setup, copy server/.env.example to server/.env and configure the same demo ADMIN_EMAIL and ADMIN_PASSWORD values before starting the server against a fresh demo database. For the hosted demo, set the same values in Render Environment settings. Then choose Sign in to access the Admin role.


## Feature status

| Requirement | Status |
|---|---|
| M1 Auth & roles | Implemented; JWT, bcrypt, server role checks |
| M2 Live feed | Implemented; persisted sequence, legal overs, scoring, looping scenarios |
| M3 Realtime & replay | Local 50-client test: max 57 ms, ordered reconnect pass; hosted test pending |
| M4 Predictions | Implemented; one per over, lock, 10/3/0 points, live leaderboard |
| M5 Chat | Implemented; 5/10s per account; AI moderation, actual local 201/422 checks |
| M6 AI | Grounded nonblocking commentary, Ask and moderation; hosted quota verification pending |
| M7 Product quality | Mobile/tablet/desktop, all five panels and error/empty states tested |
| G1 / G2 | Optional Redis relay and three-highlight innings summary implemented; live two-instance test pending |
| Bonus | Offline scorecard tested locally; wicket push and voice implemented, real-device verification pending |

## Required API

| Method | Endpoint |
|---|---|
| GET | `/api/health` |
| POST | `/api/auth/signup` |
| POST | `/api/auth/login` |
| GET | `/api/matches` |
| GET | `/api/matches/:id/balls?since=<sequence>` |
| WS | `/ws?matchId=<id>&since=<sequence>` |
| POST | `/api/matches/:id/predictions` |
| GET | `/api/matches/:id/leaderboard` |
| POST | `/api/matches/:id/chat` |
| POST | `/api/matches/:id/ask` |
| GET | `/api/matches/:id/simulate` (admin only) |

## Tests

```powershell
# Isolated checks — do not use real provider/database credentials.
$env:MONGO_URI=""; $env:GEMINI_API_KEY=""; $env:REDIS_URL=""
npm test --prefix server
node --test client/qa/offlineScorecard.test.mjs
npm run build --prefix client
node server/qa/production-smoke.mjs
```

Local results: **43/43 server tests**, **2/2 offline tests**, production build and 320/390/768/1440 px browser checks passed. Browser QA: `node client/qa/scorecardFinal.mjs` with local app running.

## AI usage log

| Tool | Purpose | Safety |
|---|---|---|
| ChatGPT / Codex | Development assistance, tests, documentation | Reviewed code and actual local results |
| Gemini Developer API | Commentary, Ask, moderation, innings highlights | Structured validated output, recorded facts only, nonblocking queues, labelled fallback; moderation fails closed |
| Browser Speech Recognition API | Optional voice Ask | User reviews transcription before submitting |

See [architecture.md](architecture.md) and [Redis scaling](server/redis-scaling.md).

Stadium image: [Trent Bridge at Night](https://commons.wikimedia.org/wiki/File:Trent_Bridge_at_Night.JPG), PaddyBriggs, public domain.

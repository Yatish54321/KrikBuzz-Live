# G1: two-instance Redis Pub/Sub (optional)

This scales the WebSocket/read hub, not the simulator. Keep one leader and one or more followers against the **same dedicated Mongo database**. The leader is the only simulator and HTTP mutation writer. Followers serve read APIs and WebSocket connections; route signup, prediction, chat, admin simulate and push-subscription HTTP writes to the leader. Direct follower writes return HTTP 503. Login/Ask and reads are allowed on followers. This deliberately preserves existing writer-side prediction locking and per-account chat rate limiting; Redis Pub/Sub is not a distributed database lock.

Configuration on both processes (put actual credentials privately in ignored .env or environment, never in Git):

- MONGO_URI: same dedicated Mongo endpoint; the app uses cricbuzz_live.
- JWT_SECRET: same strong secret so authentication works consistently.
- REDIS_URL: same authorized Redis URL, redis:// or rediss://.
- REDIS_CHANNEL: same private namespace (default cricbuzz-live:demo:v1).
- SIMULATOR_ROLE: leader on exactly one process, follower on all others.
- PORT: unique port per process (e.g. 4000 and 4001).

If REDIS_URL is blank, normal single-node mode is unchanged. Redis requires explicit role/shared Mongo; the follower does not start a ball timer or bootstrap/admin-settle writes. Do not start a second leader against an existing simulator. There is no automatic leader election or failover. Keep Redis privately authenticated and restrict network access.

Delivery: committed ball -> leader local hub + Redis publish -> follower subscribes, repairs any missing sequence from Mongo, refreshes durable score state, and delivers in order. Source ID suppresses the local publish echo. On relay loss, sockets close with 1012 so reconnects replay from Mongo. Redis is best-effort, Mongo is authoritative. Side events (commentary, chat, leaderboard, innings-summary) relay as well.

Mock/integration test (no Redis/Mongo credentials needed; actual two WebSocket server instances and 50 clients over loopback with a deterministic shared-store fixture):

    cd D:\Leo2\server
    $env:AI_PROVIDER='preview'
    node --test tests/redis-relay.test.js

Verified 2026-12-27: mock broker integration passed 3/3 (two actual local hubs, 50 fans; max initial fanout 32ms, dropped publication repaired, exact replay, no duplicate side events, writer-only API guard). Windows laptop has no Redis service. Separately, official Debian Redis 8.0.2 was extracted inside an isolated Linux QA workspace without system installation. A real randomized loopback Redis process returned PONG. Two independent Node hub processes running the exact relay/hub implementation and 50 WebSocket clients passed: max initial fanout 22ms, no duplicate echo, deliberately missed publication repaired from a shared durable file fixture, exact reconnect replay and single chat/commentary events. Redis DBSIZE 0 and test process terminated. No actual Mongo credentials/data were used in this Redis test; real Atlas persistence was verified separately. A combined deployed Redis+Atlas runtime and hosted M3 evaluation remain deferred.

Reproduce against an authorized local isolated Redis only (the test rejects remote hosts and uses a random QA namespace, no Redis keys or Mongo writes):

    cd D:\Leo2\server
    $env:REDIS_QA_URL='redis://127.0.0.1:6379'
    node qa/redis-live.mjs

No public deployment, paid plan, or provisioning was performed.

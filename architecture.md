# Architecture — KrikBuzz Live

## System diagram

```mermaid
flowchart LR
    U[React / Vite fan or admin] <-->|REST / JWT| S[Express API]
    U <-->|Native WebSocket / replay| H[WebSocket hub]
    T[T20 simulator / 2.75 s tick] --> L[Single-writer match lock]
    L --> D[(MongoDB)]
    D --> H
    S <--> D
    L --> Q[Bounded background AI]
    S --> Q
    Q --> G[Gemini Developer API]
    Q --> D
    Q --> H
    H -. optional publish .-> R[(Redis Pub/Sub)]
    R -. ordered relay .-> F[Read-only follower hubs]
    F -. committed replay .-> D
    D --> P[Wicket push queue]
    P --> W[Opted-in browser]
```

## Data model

| Collection / model | Key fields | Constraints and purpose |
|---|---|---|
| User | name, email, passwordHash, role | Unique normalized email; bcrypt hashes; role fan/admin, not client-assigned |
| Ball | matchId, sequence, event, state, timestamps | Unique `(matchId,sequence)`; event + resulting match state stored before broadcast; contiguous replay and recovery |
| Prediction | matchId, userId, name, innings, over, bucket, status, points, actualRuns | Unique `(matchId,userId,innings,over)`; bucket enum; lock/scoring status |
| ChatMessage | matchId, matchNumber, userId, name, text, timestamps | Indexed logical match room and recent history; text max 300; only moderated approved messages persisted |
| PushSubscription | unique endpoint, userId, matchId, browser keys, expiresAt | Owned by authenticated user; bounded subscriptions, expiry TTL; only approved HTTPS push endpoints |

Match ID remains `demo`; logical match number and innings increase as simulations loop. The latest persisted ball state restores its scoreboard, innings, legal deliveries, wickets, striker, target, result and sequence. Innings highlights are persisted with the match/ball state and restored through the recent-summary API.

## Event flow

1. One simulator advances a real cricket scoring state every 2.75 seconds, including extras/free-hits, legal balls, strike rotation, wickets, two innings and chase results. Three deterministic scenarios rotate so outcomes differ while remaining reproducible.
2. Commit each delivery + resulting state to MongoDB before publishing sequence-numbered events to the match WebSocket hub. Reconnection registers a buffering client, loads every missed sequence from storage, deduplicates, delivers in order and transitions to live. The client maintains last sequence and reconnects automatically.
3. The same delivery lock prevents duplicate prediction writes and locks an over on its first delivery. At settlement, award 10 points exact / 3 adjacent / 0 otherwise, then publish leaderboard updates.
4. Chat enforces a five-attempt/10s account-wide limit, validates message and room, obtains the AI moderation decision, then saves and broadcasts accepted text. A new match cannot receive delayed messages from the old room.
5. An immediate factual commentary line never blocks ball delivery. A bounded background queue asks Gemini for valid fact-derived commentary; valid results are saved and broadcast as separate side events. The same model supports three grounded innings highlights. Ask classifies intent, and the server renders the answer from recorded match data only.
6. The built service worker caches only the public shell and sanitized score snapshot. Offline information is explicitly stale; private API data stays out of the cache. Wicket push uses voluntary subscription/VAPID and runs independently of the scoreboard. Speech recognition fills the Ask field for user review.

## Trade-offs

- **Native WebSocket and single writer:** simple ordering, reliable persistence and understandable fresher-level code; one writer per match database limits scale. Optional Redis Pub/Sub isolates additional read-only hubs, heals replay gaps through Mongo; does not implement distributed leader election.
- **Durability first:** wait for committed ball before fanout; a slower database can increase delivery latency, but clients never receive uncommitted scores. A local 50-client benchmark does not establish internet-scale capacity.
- **Bounded, grounded AI:** precomputed factual alternatives, validated output, bounded queue and timeout prevent fabricated numbers and AI failures from stalling the live feed. Real provider quotas may require a suitable plan or model; fallback is explicitly labelled; chat fails closed on provider outage.
- **Security:** signup cannot choose admin role; JWT/bcrypt and server authorization enforce roles. Unique indexes and per-account throttling protect integrity. Secrets are injected at runtime, never committed.
- **Hosting:** combined Express server makes REST/WS same-origin. Render Free may sleep after inactivity; test cold start separately from the warm 50-client test. Use a dedicated submission database/cluster, never two active writers against the same database.
- **Accessibility:** stable Live text, gentle status dots, readable score numbers, distinct visual and semantic controls, responsive mobile/tablet/desktop panels; reduced motion suppresses large decorative animations.

## Verification scope

Local contract and regression: 43/43 server tests, 2/2 offline unit tests, production client build, real local MongoDB persistence and authenticated Gemini moderation, ordered 50-client fanout (max 57 ms) and reconnect. Optional Redis/voice/push tests include isolated or mocked paths; hosted concurrency, real notification delivery, microphone permission and sustained AI quota are not yet verified.

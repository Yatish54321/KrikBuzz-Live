# Architecture — KrikBuzz Live

## System diagram

```mermaid
flowchart LR
    U[React / Vite client] <-->|REST + JWT| A[Node / Express API]
    U <-->|WebSocket + ordered replay| H[WebSocket hub]
    T[T20 simulator — 2.75s] --> D[(MongoDB)]
    A <--> D
    D --> H
    T --> Q[Async AI queue]
    A --> G[Gemini API]
    Q <--> G
    Q --> D
    Q --> H
    H -. optional .-> R[Redis Pub/Sub]
    R -.-> F[Read-only follower hubs]
    T --> P[Wicket push queue]
    P --> U
```

**Flow:** Persist every ball and its resulting score before broadcasting. Reconnecting clients replay missing sequences in order. AI commentary and notifications run asynchronously without blocking scoring.

## Data model

| Model | Main fields | Constraint |
|---|---|---|
| User | name, email, passwordHash, role | Unique email; bcrypt; fan/admin |
| Ball | matchId, sequence, event, state | Unique matchId + sequence; durable replay |
| Prediction | matchId, userId, innings, over, bucket, status, points | One per fan/innings/over; lock at first delivery |
| ChatMessage | matchId, matchNumber, userId, text, createdAt | Indexed room; moderated messages only |
| PushSubscription | endpoint, userId, keys, expiresAt | Unique endpoint; ownership and expiry |

The latest persisted ball state restores the match, score, innings and sequence.

## Trade-offs

| Decision | Benefit | Limitation |
|---|---|---|
| One simulator writer + native WebSockets | Reliable order; simpler locking | Additional hubs need optional Redis |
| MongoDB commit before fanout | Durable score and replay | Latency depends on database |
| Background, grounded Gemini | Nonblocking feed; factual answers | Quota/timeouts require labelled fallback; chat fails closed |
| JWT + bcrypt + server roles | Secure role-based authentication | Requires private runtime secrets |
| Same-origin hosting + public PWA cache | Straightforward deployment; offline scorecard | Free hosting can cold-start; offline score is stale |

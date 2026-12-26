# Krikbuzz Live

A real-time, mobile-first cricket match centre with AI ball-by-ball commentary, grounded match Q&A, over predictions & live leaderboard, rate-limited & moderated fan chat, and race-free WebSocket replay.

## Highlights

- **Always-live demo match (`demo`)**: Realistic ball simulator ticks every 2.5s and loops forever with strictly increasing `seq` numbers across match cycles.
- **Race-free WebSocket catch-up (`/ws?matchId=<id>&since=<seq>`)**: Reconnecting fans receive every missed ball in exact `seq` order *before* live deliveries, with zero gaps or duplicates.
- **Auth & RBAC**: `scrypt` password hashing with random per-user salt, `timingSafeEqual` verification, HS256 JWT Bearer auth, server-enforced `fan` / `admin` roles (`POST /api/auth/signup` always assigns `fan`).
- **Over Predictions & Leaderboard**: Lock before each over begins, one pick per fan per over, exact = **10 pts**, adjacent = **3 pts**, automatic scoring on the 6th legal ball, live WS leaderboard updates.
- **Fan Chat**: Realtime WebSocket delivery, sliding-window rate limit (**5 msgs / 10 s → HTTP 429**), dual-layer moderation blocking abuse/threats/spam (**HTTP 422**).
- **Grounded AI (M6)**:
  - One-line ball commentary generated asynchronously (never blocks live ball fan-out).
  - **Ask the Match** answers strictly from stored SQLite ball statistics, runs a **post-generation numeric verifier** against the JSON snapshot, and refuses unsupported questions (weather, tickets, future predictions, historical records).
- **Good-to-have & Bonus**:
  - **G1**: Redis pub/sub horizontal scaling adapter (`docker-compose.yml` + `nginx.conf` for 2 instances).
  - **G2**: AI innings summary with 3 highlights emitted when an innings finishes.
  - **Bonus**: Browser push notifications for wickets, offline-capable PWA (`sw.js` + cached scorecard), and voice **"Ask the Match"** (Web Speech API).

## Quick Start

```bash
# 1. Install dependencies
npm run install:all

# 2. Build the frontend
npm run build

# 3. Start the server (serves API + WebSocket + built React app on port 4000)
npm start
```

Open `http://localhost:4000`.

### Demo Accounts
| Role | Email | Password |
| :--- | :--- | :--- |
| Fan | `fan@krikbuzz.live` | `Fan@1234` |
| Admin | `admin@krikbuzz.live` | `Admin@1234` |

*(No API keys are required! Optional `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY` can be set in `.env` to upgrade commentary, Q&A, and moderation to an external LLM while keeping the exact same zero-hallucination guardrails.)*

## API Contract

| Method & Path | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/health` | Public | `{ "status": "ok", ... }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (always `role: "fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | Lists matches with live scorecard snapshots |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ "balls": [...] }` every ball strictly after `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed balls in order, then streams `{ type: "ball", seq, ... }` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); `409` if locked or duplicate |
| `GET /api/matches/:id/leaderboard` | Public | Ranked fan scores |
| `POST /api/matches/:id/chat` | Bearer | `{ text }`; `429` over 5/10s, `422` if blocked by moderation |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, grounded, refused, source, facts }` |
| `POST /api/matches/:id/simulate` | Admin | Step balls, force events (`4`, `6`, `W`, `WD`, `NB`), pause/resume, or reset cycle |

## Verification Tests

```bash
npm test              # Unit tests (scorecard math, locking, scoring, moderation, Q&A, pub/sub)
npm run test:contract # Full HTTP + WebSocket contract suite against live server
npm run test:load     # 50 concurrent WS clients (<1s fan-out) + reconnect replay test
```

## Scaling to 2 Instances with Redis (G1)

```bash
docker compose up --build
```

Runs `api-1`, `api-2`, `redis`, and `nginx` load balancer on port `4000`. Every simulated ball published on `api-1` is broadcast across Redis pub/sub to sockets connected on both `api-1` and `api-2`.

## Walkthrough Notes

### 1. How a reconnecting fan gets every missed ball without gaps or duplicates
When a client connects to `/ws?matchId=demo&since=N`, the hub **first subscribes to the match's pub/sub channel** and registers the client in `mode = 'replaying'` with a `buffer[]`. It then queries SQLite for all rows with `seq > N` ordered ascending, sends them in order updating `lastSentSeq`, flushes any live balls buffered during replay while skipping any `seq <= lastSentSeq`, emits `replay_complete`, and finally switches the client to `mode = 'live'`. This guarantees exact-once, strictly ordered delivery across disconnects.

### 2. How we stop the AI from inventing stats
1. **Strict grounding**: `/ask` builds an authoritative JSON stats snapshot directly from SQLite ball records (`computeNextBattingState` + `buildStatsSnapshot`).
2. **Pre-LLM refusal**: Questions asking for external/unknown info (weather, tickets, salaries, future predictions, historical records) are refused immediately before calling any model.
3. **Post-generation numeric verifier**: Every number in an LLM response is checked against the numbers extracted from the stats snapshot. If any ungrounded number appears, the response is rejected and replaced by the deterministic grounded engine.

### 3. What breaks first at 100,000 concurrent fans (and how to fix it)
1. **Single-node WebSocket fan-out & event-loop serialization**: A single Node process sending JSON frames to 100k sockets saturates CPU & NIC bandwidth. *Fix*: Shard across ~10–20 WS gateway nodes behind L4/L7 LB using **Redis pub/sub** (or NATS/Kafka) — already abstracted in `pubsub.js` — and serialize each ball frame once to a shared `Buffer` per room.
2. **SQLite write/read contention & replay storms**: When 50k fans reconnect simultaneously after a stadium network blip, querying SQLite per socket kills disk I/O. *Fix*: Move persistent storage to Postgres with read replicas, cache the last ~300 balls per match in a **Redis ring buffer/stream (`XADD`/`XRANGE`)**, add jittered exponential backoff on client reconnects, and serve static snapshots/scores from CDN edge cache.
3. **In-memory rate limiter & broadcast storms**: Per-process sliding windows break behind multiple replicas and hot-match chat floods fan out quadratically (`O(messages × fans)`). *Fix*: Use Redis Lua sliding-window counters for chat rate limits and throttle/batch chat fan-out (e.g., max 20 msgs/sec per room or sampled "slow mode").

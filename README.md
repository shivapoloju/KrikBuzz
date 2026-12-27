# Krikbuzz Live

[![Live Demo](https://img.shields.io/badge/LIVE_DEMO-Launch_Krikbuzz_Live-10b981?style=for-the-badge&logo=railway&logoColor=white)](https://krikbuzz-live-production-f928c4e3.up.railway.app)
[![Health Check](https://img.shields.io/badge/API_Health-%2Fapi%2Fhealth-0ea5e9?style=for-the-badge&logo=checkmarx&logoColor=white)](https://krikbuzz-live-production-f928c4e3.up.railway.app/api/health)

A real-time, mobile-first cricket match centre with AI ball-by-ball commentary, live win probability, Manhattan & Worm charts, over predictions & leaderboard, rate-limited & moderated fan chat, crowd reactions, live polls, zero-hallucination match Q&A, and race-free WebSocket replay.

> **Live App:** [krikbuzz-live-production-f928c4e3.up.railway.app](https://krikbuzz-live-production-f928c4e3.up.railway.app) · **WebSocket:** `wss://krikbuzz-live-production-f928c4e3.up.railway.app/ws?matchId=demo&since=0`

---

## Highlights

- **Always-live demo match (`demo`)**: Realistic ball simulator ticks every 2.5s and loops forever with strictly increasing `seq` numbers across match cycles.
- **Race-free WebSocket catch-up (`/ws?matchId=<id>&since=<seq>`)**: Reconnecting fans receive every missed ball in exact `seq` order *before* live deliveries, with zero gaps or duplicates.
- **Auth & RBAC**: `scrypt` password hashing with random per-user salt, `timingSafeEqual` verification, HS256 JWT Bearer auth, server-enforced `fan` / `admin` roles (`POST /api/auth/signup` always assigns `fan`).
- **Over Predictions & Leaderboard**: Lock before each over begins, one pick per fan per over, exact = **10 pts**, adjacent = **3 pts**, automatic scoring on the 6th legal ball, live WS leaderboard updates.
- **Fan Chat**: Realtime WebSocket delivery, sliding-window rate limit (**5 msgs / 10 s → HTTP 429**), dual-layer moderation blocking abuse/threats/spam (**HTTP 422**).
- **Grounded AI (M6)**:
  - One-line ball commentary generated asynchronously (never blocks live ball fan-out).
  - **Ask the Match** answers strictly from stored SQLite ball statistics, runs a **post-generation numeric verifier** against the JSON snapshot, and refuses unsupported questions (weather, tickets, future predictions, historical records).
- **Match Centre Extras**:
  - **Live Win Probability**: Deterministic model computed from current run rate, wickets in hand, target/RRR, and balls remaining.
  - **Analytics Tab**: Pure SVG **Manhattan** (runs per over with wicket dots), **Worm** (cumulative runs comparison), and delivery breakdown charts.
  - **Crowd Pulse & Live Polls**: Rate-limited floating emoji reactions broadcast live, plus persistent one-vote-per-fan match winner polls.
  - **Key-Moment Filters & Stadium Sound FX**: Filter ball feed by `All` / `4s & 6s` / `Wickets` / `Extras`, plus opt-in Web Audio API boundary/wicket chimes.
- **Good-to-have & Bonus**:
  - **G1**: Redis pub/sub horizontal scaling adapter (`docker-compose.yml` + `nginx.conf` for 2 instances).
  - **G2**: AI innings summary with 3 highlights emitted when an innings finishes.
  - **Bonus**: Browser push notifications for wickets, offline-capable PWA (`sw.js` + cached scorecard), and voice **"Ask the Match"** (Web Speech API + optional spoken replies).

---

## Architecture

### 1. System Overview

```mermaid
flowchart TB
    subgraph Clients["Clients (Mobile-First PWA)"]
        Web["React 18 + Vite + Tailwind"]
        SW["Service Worker (sw.js) + Offline Cache"]
        Voice["Web Speech API + Notifications + Web Audio"]
        Web --- SW
        Web --- Voice
    end

    subgraph Edge["Single Origin / Reverse Proxy"]
        Nginx["Nginx LB (optional in docker-compose)"]
    end

    subgraph Backend["Node.js Backend (Express + ws)"]
        REST["REST API Router (routes.js)"]
        Auth["Auth & RBAC Middleware (auth.js)"]
        WS["WebSocket Hub (wsHub.js)"]
        Sim["Ball Simulator (simulator.js)"]
        Cricket["Cricket Engine & Win Prob (cricket.js)"]
        AI["Grounded AI & Moderation (ai.js)"]
        PubSub["PubSub Adapter (pubsub.js)"]

        REST --> Auth
        REST --> Cricket
        REST --> AI
        REST --> PubSub
        Sim --> Cricket
        Sim --> PubSub
        Sim -.->|"async, non-blocking"| AI
        AI -.->|"commentary / summary"| PubSub
        PubSub --> WS
    end

    subgraph Storage["Persistence & Optional Services"]
        SQLite[("SQLite (WAL Mode)")]
        Redis[("Redis Pub/Sub (G1 Scaling)")]
        LLM["Optional LLM (Gemini / Groq / OpenRouter)"]
    end

    Web <-->|"HTTPS REST /api/*"| Nginx
    Web <-->|"WSS /ws?matchId=...&since=..."| Nginx
    Nginx <--> REST
    Nginx <--> WS
    REST --> SQLite
    Sim --> SQLite
    WS --> SQLite
    PubSub <--> Redis
    AI -.->|"optional, 4s timeout + verifier"| LLM
```

### 2. Race-Free WebSocket Replay Flow

Guarantees reconnecting fans receive **every missed ball in exact ascending `seq` order, with zero gaps and zero duplicates**, even if a live ball fires mid-replay:

```mermaid
sequenceDiagram
    autonumber
    participant C as Fan Client
    participant H as WS Hub
    participant P as Pub/Sub
    participant DB as SQLite

    C->>H: Connect /ws?matchId=demo&since=N
    H->>P: Ensure subscribed to match:demo
    H->>H: Register client (mode="replaying", lastSentSeq=N, buffer=[])
    H->>DB: SELECT * FROM balls WHERE seq > N ORDER BY seq ASC
    DB-->>H: Missed balls [N+1 .. M]
    H->>C: snapshot (current scorecard + viewers)
    loop Each missed ball in order
        H->>C: ball (seq, isReplay=true)
        Note over H: Advance lastSentSeq
    end
    Note over P,H: Any live ball M+1 arriving during replay is pushed to buffer[]
    H->>C: Flush buffer[] where seq > lastSentSeq (deduplicated)
    H->>H: Switch client mode="live"
    H->>C: replay_complete (replayedCount, lastSeq)
    P-->>H: Live ball M+2
    H->>C: ball (seq=M+2, isReplay=false)
```

### 3. Grounded AI & Guardrail Pipeline

```mermaid
flowchart LR
    subgraph Commentary["M6(a) Live Commentary (Non-blocking)"]
        B1["Ball Committed & Broadcast"] --> C1["Generate 1-line commentary"]
        C1 --> C2{"LLM Key Set?"}
        C2 -->|"Yes"| C3["Gemini / Groq / OpenRouter (facts only)"]
        C2 -->|"No / Timeout"| C4["Deterministic Broadcaster Line"]
        C3 --> C5["Persist & Emit type=commentary"]
        C4 --> C5
    end

    subgraph Ask["M6(b) Ask the Match (Zero-Hallucination)"]
        Q1["POST /api/matches/:id/ask"] --> Q2["Build Stats Snapshot from SQLite"]
        Q2 --> Q3{"Unsupported Topic?"}
        Q3 -->|"Weather / Tickets / Future / History"| Q4["Immediate Refusal (grounded=false)"]
        Q3 -->|"Supported"| Q5{"LLM Key Set?"}
        Q5 -->|"Yes"| Q6["LLM Prompt with Stats JSON Only"]
        Q6 --> Q7["Post-Gen Numeric Verifier"]
        Q7 -->|"All numbers in snapshot"| Q8["Return Verified Answer"]
        Q7 -->|"Hallucinated number detected"| Q9["Fallback Deterministic Engine"]
        Q5 -->|"No / Error"| Q9
        Q9 --> Q8
    end
```

### 4. Horizontal Scaling Across 2 Instances (G1)

```mermaid
flowchart LR
    Fans["Fans (API + WebSockets)"] --> LB["Nginx (ip_hash, port 4000)"]
    LB --> A1["api-1 (AUTO_SIM=true)"]
    LB --> A2["api-2 (AUTO_SIM=false)"]
    A1 <-->|"match:demo"| R[("Redis 7 Pub/Sub")]
    A2 <-->|"match:demo"| R
    A1 --> DB[("Shared SQLite DB")]
    A2 --> DB
```

Run with:

```bash
docker compose up --build
```

Every ball simulated on `api-1` is published to Redis and fanned out in real time to WebSocket clients connected on both `api-1` and `api-2`.

---

## Database Schema

All persistent state lives in SQLite (`server/data/krikbuzz.db`) in WAL mode with foreign keys enabled:

| Table | Purpose | Key Constraints / Indexes |
| :--- | :--- | :--- |
| `users` | Registered fans and admins | `UNIQUE(email)` (`COLLATE NOCASE`), `role IN ('fan', 'admin')` |
| `matches` | Match metadata, rosters, cycle state | `id` PK (`demo`, `mi-csk`) |
| `balls` | Sequenced delivery log + AI commentary | `UNIQUE(match_id, seq)`, `idx_balls_match_seq` |
| `predictions` | Per-over bucket picks and scored points | `UNIQUE(match_id, user_id, cycle, innings, over_num)` |
| `chat_messages` | Moderated fan chat history | `idx_chat_match_time` |
| `innings_summaries` | AI innings summaries with 3 highlights (G2) | `UNIQUE(match_id, cycle, innings)` |
| `poll_votes` | Persistent fan poll votes | `UNIQUE(match_id, user_id, poll_id)` |

---

## Project Structure

```text
krikbuzz-live/
├── docker-compose.yml              # 2-instance scaling demo (Redis + Nginx)
├── nginx.conf                      # WebSocket-aware load balancer config
├── .env.example                    # Optional LLM keys, REDIS_URL, JWT_SECRET
├── package.json                    # Root dev, build, start & test scripts
├── server/
│   ├── package.json
│   └── src/
│       ├── index.js                # Express + HTTP + WS bootstrap & seeding
│       ├── config.js               # Environment & AI provider config
│       ├── db.js                   # SQLite schema, WAL setup & transactions
│       ├── auth.js                 # scrypt hashing, HS256 JWT & RBAC middleware
│       ├── pubsub.js               # InMemoryPubSub & RedisPubSub adapter
│       ├── cricket.js              # Scorecard math, Win Prob, stats snapshot, locking
│       ├── simulator.js            # Realistic looping ball simulator & over scorer
│       ├── ai.js                   # Commentary, grounded Ask Q&A, numeric verifier, moderation
│       ├── wsHub.js                # Race-free replay WS hub & fast fan-out
│       └── routes.js               # REST API endpoints & sliding-window rate limiters
├── client/
│   ├── package.json
│   ├── vite.config.js              # Dev proxy for /api and /ws
│   ├── public/
│   │   ├── manifest.webmanifest    # PWA manifest
│   │   ├── sw.js                   # Service worker (offline scorecard cache)
│   │   └── icon.svg                # App icon
│   └── src/
│       ├── main.jsx                # React mount & SW registration
│       ├── index.css               # Tailwind v4 broadcast dark theme & animations
│       ├── api.js                  # REST client + Bearer token + offline cache
│       ├── sound.js                # Web Audio API stadium chimes
│       ├── useMatchSocket.js       # Auto-reconnecting WS hook tracking lastSeq
│       ├── App.jsx                 # Mobile-first shell, tabs, alerts & state
│       └── components/
│           ├── Scoreboard.jsx      # Live score, CRR/RRR, batters/bowler, win prob bar
│           ├── BallFeed.jsx        # Sequenced feed + key-moment filters
│           ├── ScorecardTable.jsx  # Full batting, bowling & fall of wickets
│           ├── AnalyticsPanel.jsx  # SVG Manhattan, Worm & scoring breakdown charts
│           ├── PredictionsPanel.jsx# Over bucket picker & live leaderboard
│           ├── ReactionsBar.jsx    # Floating emoji reactions & live fan poll
│           ├── ChatPanel.jsx       # Realtime chat with 422/429 handling
│           ├── AskMatchPanel.jsx   # Grounded Q&A + voice mic + speech output
│           ├── AuthModal.jsx       # Sign up / log in + demo quick-fill
│           └── AdminPanel.jsx      # Admin-only simulator controls
└── tests/
    ├── unit.test.js                # Scorecard math, locking, scoring, win prob, Q&A, pub/sub
    ├── contract.test.js            # End-to-end HTTP + WS contract suite
    └── load-50ws.test.js           # 50 concurrent WS clients (<1s) + reconnect replay
```

---

## API Contract

| Method & Path | Auth | Description |
| :--- | :--- | :--- |
| `GET /api/health` | Public | `{ "status": "ok", ... }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (always `role: "fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/auth/me` | Bearer | Current authenticated user |
| `GET /api/matches` | Public | Lists matches with live scorecard snapshots & win probability |
| `GET /api/matches/:id` | Public | Full match detail, scorecard, summaries, leaderboard |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ "balls": [...] }` every ball strictly after `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed balls in order, then streams live events (`ball`, `commentary`, `chat`, `leaderboard`, `innings_summary`, `reaction`, `poll`) |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); `409` if locked or duplicate |
| `GET /api/matches/:id/predictions/me` | Bearer | Fan's own pending and scored predictions |
| `GET /api/matches/:id/leaderboard` | Public | Ranked fan scores |
| `GET /api/matches/:id/chat?limit=50` | Public | Recent moderated chat messages |
| `POST /api/matches/:id/chat` | Bearer | `{ text }`; `422` if blocked by moderation, `429` over 5/10s |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, grounded, refused, source, facts }` |
| `POST /api/matches/:id/reactions` | Optional | `{ emoji }`; rate-limited realtime reaction broadcast |
| `GET /api/matches/:id/poll` | Optional | Current match poll counts & percentages |
| `POST /api/matches/:id/poll/vote` | Bearer | `{ optionId }` (`team_a`, `team_b`, `thriller`); `409` on repeat vote |
| `POST /api/matches/:id/simulate` | Admin | Step balls, force events (`4`, `6`, `W`, `WD`, `NB`), pause/resume, or reset cycle |

---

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

---

## Verification Tests

```bash
npm test              # Unit tests (scorecard math, locking, scoring, win prob, moderation, Q&A, pub/sub)
npm run test:contract # Full HTTP + WebSocket contract suite against live server
npm run test:load     # 50 concurrent WS clients (<1s fan-out) + reconnect replay test
```

Latest measured run:
- **Unit & Contract**: 10/10 passing
- **50-client WS load test**: 250/250 deliveries (`avg=11.1ms`, `p95=15.3ms`, `max=16.0ms`); 10/10 reconnect replays in exact sequence order

---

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

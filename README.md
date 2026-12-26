# Krikbuzz Live

Real-time cricket match centre with WebSocket ball-by-ball updates, ordered reconnect replay, over predictions, moderated fan chat, and match Q&A.

## Overview

The backend runs a continuous T20 match simulator (`demo`) that bowls a delivery every 2.5 seconds and fans it out over WebSockets (`/ws`). Clients track the last received sequence number (`seq`) and pass `?since=<seq>` on reconnect to replay missed deliveries in order before resuming live updates.

The frontend is a React PWA with a live scoreboard, win probability bar, team-wise batting/bowling scorecard, ball-by-ball commentary, over predictions + leaderboard, fan chat, and voice-enabled match Q&A.

## Stack

- Client: React 19, Vite, Tailwind CSS, Service Worker
- Server: Node.js, Express, `ws`
- Database: PostgreSQL (`pg`, with automatic `pg-mem` fallback when `DATABASE_URL` is unset)
- Cache & Pub/Sub: Redis (`ioredis`) for multi-instance WebSocket fan-out, recent ball caching, and rate limiting
- AI: Groq (`llama-3.1-8b-instant`) with deterministic SQL-backed fallback

## Layout

```text
client/
  public/          PWA manifest, service worker, icon
  src/
    components/    Scoreboard, FullScorecard, BallFeed, PredictionsPanel, FanChat, AskMatch, AuthModal
    hooks/         useMatchSocket, useVoiceAsk
server/
  src/
    db/            schema.sql, migrate.js, index.js
    middleware/    auth.js, rateLimit.js
    routes/        health.js, auth.js, matches.js
    services/      matchEngine.js, simulator.js, wsHub.js, ai.js
  tests/
    contract.test.js
```

## Local Setup

Run the backend and frontend in separate terminals.

### Server

```bash
cd server
npm install
npm run dev
```

Runs on `http://localhost:4000` (API + WebSocket `/ws`).

Run contract and unit tests:

```bash
cd server
npm test
```

### Client

```bash
cd client
npm install
npm run dev
```

Runs on `http://localhost:5173` and proxies `/api` and `/ws` to `localhost:4000`.

## Environment Variables

`server/.env`:

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Server port | `4000` |
| `JWT_SECRET` | JWT signing secret | dev fallback |
| `ADMIN_EMAIL` | Seeded admin email | `admin@krikbuzz.live` |
| `ADMIN_PASSWORD` | Seeded admin password | `admin1234` |
| `DATABASE_URL` | PostgreSQL connection string (Neon / Postgres) | `pg-mem` in-memory |
| `REDIS_URL` | Redis connection string (Upstash / Redis) | in-memory fallback |
| `GROQ_API_KEY` | Groq API key for commentary, moderation, Q&A | deterministic fallback |
| `CORS_ORIGIN` | Comma-separated allowed origins | `*` |
| `SIMULATOR_INTERVAL_MS` | Ball interval for `demo` match (max 3000) | `2500` |

`client/.env`:

| Variable | Purpose | Default |
|---|---|---|
| `VITE_API_URL` | Deployed backend base URL (e.g. Railway / Render) | same-origin proxy |

## API Contract

| Method & Path | Description | Auth |
|---|---|---|
| `GET /api/health` | Health check (`{ "status": "ok" }`) | Public |
| `POST /api/auth/signup` | Register a fan account (`{ email, password, name }`) | Public |
| `POST /api/auth/login` | Log in (`{ email, password }`) | Public |
| `GET /api/matches` | List matches | Public |
| `GET /api/matches/:id/balls?since=<seq>` | Replay balls after `seq` | Public |
| `GET /api/matches/:id/stats` | Batting, bowling, and innings scorecards | Public |
| `WS /ws?matchId=<id>&since=<seq>` | Live ball stream with ordered replay | Public |
| `POST /api/matches/:id/predictions` | Predict over bucket (`0-5`, `6-10`, `11+`) | Bearer |
| `GET /api/matches/:id/leaderboard` | Match prediction leaderboard | Public |
| `POST /api/matches/:id/chat` | Send chat message (5/10s limit, moderated) | Bearer |
| `POST /api/matches/:id/ask` | Ask a grounded question about the match | Public |
| `POST /api/matches/:id/simulate` | Step, start, stop, or reset simulation | Admin |

## Deployment

- Frontend (`client/`): Vercel (`Root Directory: client`, `Build: npm run build`, `Output: dist`, `VITE_API_URL=<backend-url>`).
- Backend (`server/`): Railway, Fly.io, or Render (`Root Directory: server`, `Build: npm install`, `Start: npm start`). Attach Neon (Postgres) and Upstash (Redis) for persistence across restarts.

## Test Logins

- Fan account: register any account via the Sign Up tab in the UI (or `POST /api/auth/signup`).
- Admin account: seeded on startup from `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables (see `.env.example` for local dev).

## Feature Status

- `M1` Auth and server-enforced roles (`fan`, `admin`): Done
- `M2` Sequenced deliveries, legal-ball overs, run rate, `?since=` replay: Done
- `M3` WebSocket `<1s` fan-out and ordered `since=<seq>` reconnect replay: Done
- `M4` Over predictions (`0-5`, `6-10`, `11+`), locking, auto-scoring, leaderboard: Done
- `M5` Realtime fan chat, `5` msgs / `10s` rate limit (`429`), moderation (`422`), admin delete: Done
- `M6` Non-blocking ball commentary and grounded Ask the Match: Done
- `M7` Responsive mobile/desktop UI with loading, empty, error, and accessible states: Done
- `G1` Redis pub/sub multi-instance WS scaling + ball cache: Done
- `G2` Innings-end summary with 3 highlights: Done
- Bonus: PWA offline scorecard, wicket push notifications, voice Ask the Match: Done

## AI Usage Log

- **Commentary (`generateBallCommentary`)**: Uses Groq `llama-3.1-8b-instant` asynchronously after each ball is broadcast; falls back to deterministic delivery templates if no key is set or on timeout.
- **Ask the Match (`askTheMatch`)**: Passes SQL-aggregated stats (`balls`, `matches`, `playingXI`) to Groq with strict grounding rules and a deterministic fallback with fuzzy player-name matching.
- **Chat Moderation (`moderateChat`)**: Runs normalized pattern/link checks first, then Groq moderation; blocks abuse with HTTP `422`.
- **Innings Summary (`generateInningsSummary`)**: Generates a 1-sentence summary and 3 highlights when an innings concludes.


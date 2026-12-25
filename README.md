# Krikbuzz Live

A real-time, mobile-first cricket match centre built with React, Node.js, Express, WebSockets, PostgreSQL, Redis, and Groq.

## What It Does

- **Live Match Feed & Scoreboard**: Streams ball-by-ball updates over WebSockets (`/ws`) with sub-second fan-out. Tracks runs, wickets, legal-ball overs (`0.1` to `20.0`), current run rate, target chase math, and a clickable Playing XI view.
- **Ordered Reconnect Replay**: Each delivery has a monotonically increasing sequence number (`seq`). When a fan drops network and reconnects with `?since=<seq>`, the server replays every missed ball in order (from Redis cache or PostgreSQL) before switching back to live deliveries.
- **Always-Live Demo Match**: Built-in T20 match simulator (`demo`) bowling a delivery every 2.5 seconds and looping continuously.
- **Over Predictions & Leaderboard**: Fans predict runs (`0-5`, `6-10`, `11+`) before an over starts. Predictions lock on the first ball, allow one entry per fan per over, and auto-score on over completion (`10` points exact, `3` points adjacent).
- **Fan Chat**: Real-time match chat protected by a sliding-window rate limiter (5 messages per 10 seconds, HTTP `429`) and moderation (HTTP `422` for abusive messages).
- **Grounded AI Features (Groq `llama-3.1-8b-instant`)**:
  - **Live Ball Commentary**: Generated asynchronously from delivery data so it never blocks the live WebSocket feed.
  - **Ask the Match**: Answers questions about live scores, top scorers, bowlers, Playing XI (with typo tolerance), boundaries, and wickets strictly from stored SQL stats, refusing out-of-scope questions.
  - **Innings Summary**: Generates a summary with 3 highlights when an innings ends.
- **PWA & Extras**: Service Worker offline scorecard caching, browser push notifications on wickets, and voice input/readout for Ask the Match.

## Tech Stack

- **Frontend**: React 19, Vite, Tailwind CSS, WebSockets, Service Worker
- **Backend**: Node.js, Express, `ws`
- **Database**: PostgreSQL (`pg`, with automatic `pg-mem` fallback for zero-config local runs)
- **Caching & Scaling**: Redis (`ioredis` for WS pub/sub across instances, recent ball cache, and rate limiting)
- **Auth**: JWT Bearer tokens (`bcryptjs` password hashing, server-enforced `fan` and `admin` roles)
- **AI**: Groq (`llama-3.1-8b-instant`) with deterministic SQL-backed fallback

## Project Structure

```text
krikbuzz-live/
├── client/                  # React PWA (Vite)
│   ├── public/              # manifest.json, sw.js, icon.svg
│   └── src/
│       ├── api.js
│       ├── App.jsx
│       ├── hooks/           # useMatchSocket.js, useVoiceAsk.js
│       └── components/      # Scoreboard, BallFeed, PredictionsPanel, FanChat, AskMatch, AuthModal
├── server/                  # Node.js API + WebSocket Hub
│   ├── src/
│   │   ├── app.js
│   │   ├── index.js
│   │   ├── config.js
│   │   ├── db/              # schema.sql, migrate.js, index.js
│   │   ├── middleware/      # auth.js, rateLimit.js
│   │   ├── routes/          # health.js, auth.js, matches.js
│   │   └── services/        # matchEngine.js, simulator.js, wsHub.js, ai.js
│   └── tests/
│       └── contract.test.js
├── ARCHITECTURE.md
└── README.md
```

## API & WebSocket Contract

- `GET /api/health` -> `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` -> `{ token, user }`
- `POST /api/auth/login` `{ email, password }` -> `{ token, user }`
- `GET /api/matches` and `GET /api/matches/:id/balls?since=<seq>`
- `WS /ws?matchId=<id>&since=<seq>` -> `{ "type": "ball", "seq": ... }`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{ text }`
- `POST /api/matches/:id/ask` `{ question }` -> `{ "answer": "..." }`
- `POST /api/matches/:id/simulate` (admin only)

## Running Locally

### 1. Backend (`server/`)
```bash
cd server
npm install
npm run dev        # Starts API + WebSocket server on http://localhost:4000
```

Run the test suite:
```bash
cd server
npm test
```

### 2. Frontend (`client/`)
```bash
cd client
npm install
npm run dev        # Starts Vite dev server on http://localhost:5173
```

## Deployment

- **Backend (`server/`)**: Deploy on Render or Railway with `Root Directory: server`, `Build: npm install`, `Start: npm start`. Set `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `DATABASE_URL` (Neon Postgres), `REDIS_URL` (Upstash Redis), and `GROQ_API_KEY`.
- **Frontend (`client/`)**: Deploy on Vercel with `Root Directory: client`, `Build: npm run build`, `Output: dist`, and set `VITE_API_URL` to your deployed backend URL.

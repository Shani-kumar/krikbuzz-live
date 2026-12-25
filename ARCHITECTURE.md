# Architecture · Krikbuzz Live

## System Overview

```
React PWA (Mobile-First)
   ├── REST (/api/*) ──────────────────────┐
   └── WebSocket (/ws?matchId=demo&since=) ┼──▶ Express + wsHub (Node.js)
                                                    ├── PostgreSQL (pg / pg-mem fallback)
                                                    ├── Redis Pub/Sub + Rate Limit (optional)
                                                    ├── Match Simulator (always-live `demo`)
                                                    └── Grounded AI Engine (Gemini/Groq/OpenAI/Fallback)
```

## 1. How a Reconnecting Fan Gets Missed Balls Without Gaps or Duplicates (`M3`)

1. Every delivery persisted in `balls` has a per-match monotonically increasing `seq` (`UNIQUE(match_id, seq)`).
2. The client tracks `lastSeqRef` in memory and connects to `/ws?matchId=<id>&since=<lastSeq>`.
3. On upgrade, `wsHub.handleConnection` sets `client.ready = false` and creates a per-client `buffer = []`.
4. While `ready === false`, any new live ball broadcast to that match is appended to `client.buffer` instead of being written directly to the socket.
5. `wsHub` queries `SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC` and streams every missed ball to the client, updating `client.lastSentSeq`.
6. Once the DB replay finishes, `wsHub` drains `client.buffer` for any event with `seq > client.lastSentSeq` and flips `client.ready = true`.
7. This guarantees **strictly ordered, gap-free, duplicate-free** delivery even if a ball is bowled mid-replay.

## 2. How We Stop the AI From Inventing Stats (`M6`)

- **Strict Grounding Context**: `POST /api/matches/:id/ask` aggregates exact batting, bowling, and scoreboard figures directly from the `balls` and `matches` tables via `getMatchContextForAsk()`.
- **Prompt Guardrails**: The LLM system prompt forbids estimating or inventing any number or player not present in the JSON context, and instructs it to refuse out-of-scope questions.
- **Non-Blocking Commentary**: `recordBall()` broadcasts the ball immediately using a fast deterministic template, then runs `generateBallCommentary()` asynchronously and emits a `commentary_update` event. LLM latency never blocks the <1s live feed.
- **Zero-Key Deterministic Fallback**: When no LLM API key is configured, a deterministic SQL-backed query engine answers core match questions from the exact aggregated tables and refuses unknown queries.

## 3. Scaling to 100,000 Fans — What Breaks First & How We Address It

1. **Single-Process WebSocket & Event Loop Saturation (Breaks First)**:
   - At 100k concurrent WebSocket connections, a single Node.js process hits file-descriptor limits (`ulimit -n`), TLS termination CPU limits, and memory pressure (~50–100 KB per socket = 5–10 GB RAM).
   - **Solution**: Run multiple stateless WS/API instances behind an L7 load balancer with **Redis Pub/Sub** (`wsHub.initRedis()` already fans out match events across instances via `krikbuzz:match:<id>`). Offload TLS termination to the edge/load balancer.
2. **Reconnect Stampede ("Thundering Herd") on PostgreSQL**:
   - If 100k mobile fans lose network on a subway/tower switch and reconnect at the same second with `?since=<seq>`, 100k simultaneous `SELECT * FROM balls WHERE match_id=$1 AND seq>$2` queries will overwhelm Postgres.
   - **Solution**: Cache the last ~200 balls per match in a **Redis List/Sorted Set** (`ZRANGEBYSCORE`) so 99% of reconnect replays are served from Redis in sub-millisecond time without touching Postgres, and add jittered exponential backoff on the client (already implemented in `useMatchSocket.js`).
3. **Database Write Contention on Chat & Predictions**:
   - High-frequency fan chat inserts and leaderboard `GROUP BY` queries can contend with ball writes.
   - **Solution**: Read replicas for `/leaderboard` and `/ask`, and Redis-backed leaderboard (`ZINCRBY` / `ZREVRANGE`) updated on over completion.

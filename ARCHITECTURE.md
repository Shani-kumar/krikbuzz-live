# Architecture

## System Flow

```text
React PWA (Vercel)
  ├── REST (/api/*) ──────────────────────────┐
  └── WebSocket (/ws?matchId=demo&since=seq) ─┼──> Express + wsHub (Railway / Node.js)
                                                     ├── PostgreSQL (Neon / pg-mem fallback)
                                                     ├── Redis (optional pub/sub, ball cache, rate limit)
                                                     ├── Match Simulator (demo match, 2.5s interval)
                                                     └── Grounded AI (Groq llama-3.1-8b-instant + fallback)
```

## Data Model

Defined in `server/src/db/schema.sql`:

- `users (id, email, password_hash, name, role, created_at)`: `role` constrained to `('fan', 'admin')`.
- `matches (id, title, team_a, team_b, status, current_innings, max_overs, batting_team, bowling_team, innings1_*, innings2_*, target, last_seq, result_text)`: Tracks match state and per-innings totals.
- `balls (id, match_id, seq, innings, over_num, ball_in_over, batsman, non_striker, bowler, runs, extras, extra_type, is_legal, is_wicket, wicket_type, dismissed_player, commentary, total_runs, total_wickets, total_legal_balls)`: `UNIQUE (match_id, seq)` with index `(match_id, seq)` for fast replay.
- `predictions (id, match_id, user_id, innings, over_num, bucket, points_awarded, actual_runs, scored)`: `UNIQUE (match_id, user_id, innings, over_num)` prevents double predictions.
- `chat_messages (id, match_id, user_id, user_name, text, created_at)`: Indexed on `(match_id, created_at DESC)`.
- `innings_summaries (id, match_id, innings, summary, highlights_json)`: `UNIQUE (match_id, innings)`.

## 1. Reconnect Replay Without Gaps or Duplicates

Every ball inserted into `balls` gets a per-match monotonically increasing `seq` (`UNIQUE (match_id, seq)`).

1. The client tracks `lastSeqRef` in `useMatchSocket.js` and connects to `/ws?matchId=<id>&since=<lastSeq>`.
2. On upgrade, `wsHub.handleConnection()` sets `client.ready = false` and creates a per-client `buffer = []`.
3. Any live ball published while `ready === false` is pushed into `client.buffer` instead of being written directly to the socket.
4. `wsHub` fetches all balls with `seq > since` in ascending `seq` order (from Redis sorted set `krikbuzz:balls:<matchId>` when Redis is connected, or from PostgreSQL).
5. After streaming the missed balls, `wsHub` drains `client.buffer` for any event with `seq > client.lastSentSeq` and flips `client.ready = true`.

This guarantees strictly ordered, gap-free, and duplicate-free delivery even if a delivery occurs mid-replay.

## 2. Keeping AI Grounded (No Invented Stats)

- **Non-blocking Commentary**: `recordBall()` broadcasts the ball immediately using a deterministic template, then runs `generateBallCommentary()` asynchronously via Groq (`llama-3.1-8b-instant`) and emits `commentary_update` only if enriched. LLM latency never blocks the live feed.
- **Grounded Ask the Match**: `getMatchContextForAsk()` aggregates exact runs, balls, strike rates, wickets, boundaries, extras, and Playing XI directly from PostgreSQL (`balls` and `matches`). That JSON is passed to Groq with strict instructions to use only numbers present in the payload and refuse out-of-scope questions.
- **Deterministic Fallback**: If `GROQ_API_KEY` is unset or times out, a SQL-backed query engine answers core match questions (including fuzzy player-name matching) and refuses unknown queries.

## 3. Moderation & Abuse Prevention

- **Chat Rate Limit**: Sliding-window limiter (`5` messages per `10s` per user per match -> HTTP `429`), backed by Redis `ZSET` when available or in-memory timestamps.
- **Moderation**: `moderateChat()` normalizes leetspeak/punctuation obfuscation, blocks spam links and abusive patterns with HTTP `422`, and optionally checks with Groq.
- **Admin Removal**: `DELETE /api/matches/:id/chat/:msgId` (admin-only) deletes a message and broadcasts `chat_deleted` over WebSockets to remove it from all connected clients.
- **WebSocket Safety**: `maxPayload` is capped at `16 KB`, client-sent WS messages are ignored (read-only subscribers), and a 30s `ping`/`pong` heartbeat prunes dead sockets.

## 4. What Breaks First at 100,000 Fans

1. **Single-Process WebSocket & Event Loop Limits (Breaks First)**:
   A single Node.js process hits file-descriptor limits (`ulimit -n`), memory pressure (~5–10 GB for 100k open sockets), and JSON serialization CPU limits.
   *Fix*: Scale horizontally behind a load balancer using the built-in Redis Pub/Sub fan-out (`krikbuzz:match:<id>`) and terminate TLS at the edge.
2. **Reconnect Stampede on PostgreSQL**:
   If 100k mobile fans drop and reconnect together with `?since=<seq>`, 100k concurrent `SELECT` queries would overload Postgres.
   *Fix*: Serve recent replays from the Redis sorted-set cache (`krikbuzz:balls:<matchId>`) with jittered exponential backoff on the client.
3. **Read/Write Contention on Leaderboards & Chat**:
   *Fix*: Route `/leaderboard` and `/stats` to PostgreSQL read replicas, or maintain a Redis `ZSET` leaderboard updated on over completion.

## 5. Key Trade-offs

- **SQL Aggregation vs. Vector RAG for Ask the Match**: Chose direct SQL aggregation over embeddings because live match stats are structured numbers that fit in a small JSON payload, avoiding vector-chunking errors on sums and counts.
- **Async Commentary vs. Blocking LLM Calls**: Broadcast balls immediately with deterministic text and enrich via `commentary_update` afterward so LLM latency never breaks the `<1s` live feed SLA.
- **Single Stateless JWT vs. Access + Refresh Tokens**: Used a single 7-day JWT with a DB existence check in `requireAuth` to match the required auth contract cleanly while still invalidating deleted sessions.
- **Zero-Config `pg-mem` Fallback**: Falls back to `pg-mem` when `DATABASE_URL` is unset so contract tests run locally without external services, while using Neon PostgreSQL in production.


import { WebSocketServer, WebSocket } from 'ws';
import Redis from 'ioredis';
import { query } from '../db/index.js';
import { config } from '../config.js';

class WsHub {
  constructor() {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
    /** @type {Map<string, Set<{ ws: WebSocket, ready: boolean, isAlive: boolean, lastSentSeq: number, buffer: any[] }>>} */
    this.matchClients = new Map();
    this.pub = null;
    this.sub = null;
    this.redisEnabled = false;
    this.heartbeatTimer = null;
  }

  async initRedis() {
    if (!config.redisUrl || config.nodeEnv === 'test') return;
    try {
      this.pub = new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, retryStrategy: () => null });
      this.sub = new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, retryStrategy: () => null });
      this.pub.on('error', () => {
        this.redisEnabled = false;
      });
      this.sub.on('error', () => {
        this.redisEnabled = false;
      });

      await Promise.all([this.pub.connect(), this.sub.connect()]);
      await this.sub.psubscribe('krikbuzz:match:*');
      this.sub.on('pmessage', (_pattern, channel, message) => {
        const matchId = channel.replace('krikbuzz:match:', '');
        try {
          const event = JSON.parse(message);
          this._fanoutLocal(matchId, event);
        } catch {
          // Ignore malformed pub/sub message
        }
      });
      this.redisEnabled = true;
      console.log('[WS] Redis pub/sub connected for multi-instance fan-out');
    } catch {
      this.redisEnabled = false;
      this.pub?.disconnect();
      this.sub?.disconnect();
      this.pub = null;
      this.sub = null;
    }
  }

  attachToServer(httpServer) {
    if (!this.heartbeatTimer) {
      this.heartbeatTimer = setInterval(() => {
        for (const [matchId, clients] of this.matchClients.entries()) {
          for (const client of clients) {
            if (!client.isAlive) {
              client.ws.terminate();
              clients.delete(client);
              continue;
            }
            client.isAlive = false;
            try {
              client.ws.ping();
            } catch {
              clients.delete(client);
            }
          }
          if (clients.size === 0) this.matchClients.delete(matchId);
        }
      }, 30000);
      this.heartbeatTimer.unref?.();
    }

    httpServer.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.handleConnection(ws, url);
      });
    });
  }

  async handleConnection(ws, url) {
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = Number(url.searchParams.get('since') || 0);
    const since = Number.isFinite(sinceParam) && sinceParam >= 0 ? Math.floor(sinceParam) : 0;

    const client = {
      ws,
      ready: false,
      isAlive: true,
      lastSentSeq: since,
      buffer: [],
    };

    ws.on('pong', () => {
      client.isAlive = true;
    });

    // Clients are read-only subscribers; ignore incoming frames
    ws.on('message', () => {});

    if (!this.matchClients.has(matchId)) {
      this.matchClients.set(matchId, new Set());
    }
    this.matchClients.get(matchId).add(client);

    ws.on('close', () => {
      const set = this.matchClients.get(matchId);
      if (set) {
        set.delete(client);
        if (set.size === 0) this.matchClients.delete(matchId);
      }
    });

    ws.on('error', () => {
      ws.close();
    });

    // M3: Replay all missed balls in strictly ascending seq order before live ones
    try {
      let replayEvents = null;

      // Use Redis sorted-set ball cache when available to avoid DB stampede on reconnects
      if (this.redisEnabled && this.pub) {
        try {
          const cached = await this.pub.zrangebyscore(
            `krikbuzz:balls:${matchId}`,
            `(${since}`,
            '+inf'
          );
          if (cached && cached.length > 0) {
            replayEvents = cached.map((item) => JSON.parse(item));
          }
        } catch {
          replayEvents = null;
        }
      }

      if (!replayEvents) {
        const { rows } = await query(
          'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC',
          [matchId, since]
        );
        replayEvents = rows.map(formatBallEvent);
      }

      for (const payload of replayEvents) {
        if (ws.readyState !== WebSocket.OPEN) break;
        try {
          ws.send(JSON.stringify(payload));
          client.lastSentSeq = Math.max(client.lastSentSeq, payload.seq);
        } catch {
          break;
        }
      }

      // Drain any live events buffered while replay query was running
      for (const bufferedEvent of client.buffer) {
        if (ws.readyState !== WebSocket.OPEN) break;
        try {
          if (bufferedEvent.type === 'ball') {
            if (bufferedEvent.seq > client.lastSentSeq) {
              ws.send(JSON.stringify(bufferedEvent));
              client.lastSentSeq = bufferedEvent.seq;
            }
          } else {
            ws.send(JSON.stringify(bufferedEvent));
          }
        } catch {
          break;
        }
      }
      client.buffer = [];
      client.ready = true;
    } catch (err) {
      client.ready = true;
      client.buffer = [];
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'error', message: 'Replay failed: ' + err.message }));
        } catch {
          // Ignore send failure on closing socket
        }
      }
    }
  }

  async publish(matchId, event) {
    if (this.redisEnabled && this.pub) {
      try {
        if (event.type === 'ball') {
          await this.pub.zadd(`krikbuzz:balls:${matchId}`, event.seq, JSON.stringify(event));
          await this.pub.zremrangebyrank(`krikbuzz:balls:${matchId}`, 0, -241);
        } else if (event.type === 'match_reset') {
          await this.pub.del(`krikbuzz:balls:${matchId}`);
        }
        await this.pub.publish(`krikbuzz:match:${matchId}`, JSON.stringify(event));
        return;
      } catch {
        // Fallback to local fanout
      }
    }
    this._fanoutLocal(matchId, event);
  }

  _fanoutLocal(matchId, event) {
    const clients = this.matchClients.get(matchId);
    if (!clients || clients.size === 0) return;

    const serialized = JSON.stringify(event);
    for (const client of clients) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      if (!client.ready) {
        client.buffer.push(event);
        continue;
      }

      if (event.type === 'ball') {
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
      }
      try {
        client.ws.send(serialized);
      } catch {
        clients.delete(client);
      }
    }
  }

  getClientCount(matchId) {
    return this.matchClients.get(matchId)?.size || 0;
  }

  async close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const set of this.matchClients.values()) {
      for (const client of set) {
        client.ws.terminate();
      }
    }
    this.matchClients.clear();
    this.wss.close();
    if (this.pub) await this.pub.quit().catch(() => {});
    if (this.sub) await this.sub.quit().catch(() => {});
  }
}

export function formatBallEvent(row) {
  return {
    type: 'ball',
    seq: Number(row.seq),
    matchId: row.match_id,
    innings: Number(row.innings),
    over: Number(row.over_num),
    ballInOver: Number(row.ball_in_over),
    batsman: row.batsman,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    runs: Number(row.runs),
    extras: Number(row.extras),
    extraType: row.extra_type,
    isLegal: Boolean(row.is_legal),
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type,
    dismissedPlayer: row.dismissed_player,
    commentary: row.commentary,
    totalRuns: Number(row.total_runs),
    totalWickets: Number(row.total_wickets),
    totalLegalBalls: Number(row.total_legal_balls),
    createdAt: row.created_at,
  };
}

export const wsHub = new WsHub();

import { Router } from 'express';
import { query } from '../db/index.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { checkChatRateLimit, rateLimitByIp } from '../middleware/rateLimit.js';
import {
  BUCKETS,
  getFullScorecard,
  getMatchContextForAsk,
  serializeMatch,
} from '../services/matchEngine.js';
import { formatBallEvent, wsHub } from '../services/wsHub.js';
import { askTheMatch, moderateChat } from '../services/ai.js';
import { simulator } from '../services/simulator.js';

const router = Router();

// GET /api/matches
router.get('/', async (_req, res) => {
  try {
    const { rows } = await query('SELECT * FROM matches ORDER BY created_at DESC');
    res.json({ matches: rows.map(serializeMatch) });
  } catch (err) {
    console.error('[Chat]', err);
    res.status(500).json({ error: 'Could not send chat message. Please try again.' });
  }
});

// GET /api/matches/:id
router.get('/:id', async (req, res) => {
  try {
    const { rows } = await query('SELECT * FROM matches WHERE id = $1', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Match not found' });

    const summariesRes = await query(
      'SELECT innings, summary, highlights_json FROM innings_summaries WHERE match_id = $1 ORDER BY innings ASC',
      [req.params.id]
    );
    const summaries = summariesRes.rows.map((s) => ({
      innings: s.innings,
      summary: s.summary,
      highlights: JSON.parse(s.highlights_json),
    }));

    res.json({ match: serializeMatch(rows[0]), summaries });
  } catch (err) {
    console.error('[Chat]', err);
    res.status(500).json({ error: 'Could not send chat message. Please try again.' });
  }
});

// GET /api/matches/:id/balls?since=<seq>
router.get('/:id/balls', async (req, res) => {
  try {
    const since = Math.max(0, Number(req.query.since || 0) || 0);
    const { rows } = await query(
      'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC',
      [req.params.id, since]
    );
    res.json({ balls: rows.map(formatBallEvent) });
  } catch (err) {
    console.error('[Balls]', err);
    res.status(500).json({ error: 'Could not load balls.' });
  }
});

// GET /api/matches/:id/stats (for scorecard batting/bowling tables)
router.get('/:id/stats', async (req, res) => {
  try {
    const [ctx, scorecard] = await Promise.all([
      getMatchContextForAsk(req.params.id),
      getFullScorecard(req.params.id),
    ]);
    if (!ctx || !scorecard) return res.status(404).json({ error: 'Match not found' });
    res.json({
      battingStats: ctx.battingStats,
      bowlingStats: ctx.bowlingStats,
      scorecard,
    });
  } catch (err) {
    console.error('[Chat]', err);
    res.status(500).json({ error: 'Could not send chat message. Please try again.' });
  }
});

// POST /api/matches/:id/predictions { innings, over, bucket } (M4)
router.post('/:id/predictions', requireAuth, async (req, res) => {
  try {
    const matchId = req.params.id;
    const { innings, over, bucket } = req.body || {};
    const inn = Number(innings);
    const overNum = Number(over);

    if (!Number.isInteger(inn) || inn < 1 || inn > 2) {
      return res.status(400).json({ error: 'innings must be 1 or 2' });
    }
    if (!Number.isInteger(overNum) || overNum < 1) {
      return res.status(400).json({ error: 'over must be a positive integer' });
    }
    if (!BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: 'bucket must be one of 0-5, 6-10, 11+' });
    }

    const mRes = await query('SELECT * FROM matches WHERE id = $1', [matchId]);
    if (mRes.rows.length === 0) return res.status(404).json({ error: 'Match not found' });
    const match = mRes.rows[0];

    if (match.status === 'completed') {
      return res.status(409).json({ error: 'Match is completed; predictions are closed' });
    }

    // Lock check: if innings already passed, or if any ball has been bowled in (innings, over)
    if (inn < Number(match.current_innings)) {
      return res.status(409).json({ error: 'Over has already started or finished (locked)' });
    }
    if (inn === Number(match.current_innings)) {
      const legalBalls = inn === 1 ? Number(match.innings1_legal_balls) : Number(match.innings2_legal_balls);
      const currentStartedOver = Math.floor(legalBalls / 6) + 1;
      const ballsInTargetOver = await query(
        'SELECT 1 FROM balls WHERE match_id = $1 AND innings = $2 AND over_num = $3 LIMIT 1',
        [matchId, inn, overNum]
      );
      if (overNum < currentStartedOver || ballsInTargetOver.rows.length > 0) {
        return res.status(409).json({ error: `Over ${overNum} has already started (predictions locked)` });
      }
    }

    if (overNum > Number(match.max_overs)) {
      return res.status(400).json({ error: `over cannot exceed ${match.max_overs}` });
    }

    // One prediction per fan per over
    const existing = await query(
      'SELECT id FROM predictions WHERE match_id = $1 AND user_id = $2 AND innings = $3 AND over_num = $4',
      [matchId, req.user.id, inn, overNum]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'You have already submitted a prediction for this over' });
    }

    const insertRes = await query(
      `INSERT INTO predictions (match_id, user_id, innings, over_num, bucket)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, match_id, user_id, innings, over_num AS over, bucket, scored, points_awarded, created_at`,
      [matchId, req.user.id, inn, overNum, bucket]
    );

    res.status(201).json({ prediction: insertRes.rows[0] });
  } catch (err) {
    console.error('[Predictions]', err);
    if (err?.code === '23505') {
      return res.status(409).json({ error: 'You have already submitted a prediction for this over' });
    }
    res.status(500).json({ error: 'Could not save prediction. Please try again.' });
  }
});

// GET /api/matches/:id/predictions/me
router.get('/:id/predictions/me', requireAuth, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, innings, over_num AS over, bucket, points_awarded, actual_runs, scored, created_at
       FROM predictions
       WHERE match_id = $1 AND user_id = $2
       ORDER BY innings DESC, over_num DESC`,
      [req.params.id, req.user.id]
    );
    res.json({ predictions: rows });
  } catch (err) {
    console.error('[Chat]', err);
    res.status(500).json({ error: 'Could not send chat message. Please try again.' });
  }
});

// GET /api/matches/:id/leaderboard (M4)
router.get('/:id/leaderboard', async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT
        u.id AS user_id,
        u.name,
        COALESCE(SUM(p.points_awarded), 0) AS points,
        COUNT(p.id) FILTER (WHERE p.scored = TRUE) AS scored_predictions,
        COUNT(p.id) FILTER (WHERE p.points_awarded = 10) AS exact_hits
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY u.id, u.name
       ORDER BY points DESC, exact_hits DESC, u.name ASC
       LIMIT 50`,
      [req.params.id]
    );

    const leaderboard = rows.map((r, idx) => ({
      rank: idx + 1,
      userId: r.user_id,
      name: r.name,
      points: Number(r.points),
      scoredPredictions: Number(r.scored_predictions),
      exactHits: Number(r.exact_hits),
    }));

    res.json({ leaderboard });
  } catch (err) {
    console.error('[Chat]', err);
    res.status(500).json({ error: 'Could not send chat message. Please try again.' });
  }
});

// GET /api/matches/:id/chat
router.get('/:id/chat', async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT id, match_id, user_id, user_name, text, created_at
       FROM chat_messages
       WHERE match_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.params.id]
    );
    res.json({ messages: rows.reverse() });
  } catch (err) {
    console.error('[Chat]', err);
    res.status(500).json({ error: 'Could not send chat message. Please try again.' });
  }
});

// POST /api/matches/:id/chat { text } (M5)
router.post('/:id/chat', requireAuth, async (req, res) => {
  try {
    const matchId = req.params.id;
    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Chat text is required' });
    }
    if (text.length > 500) {
      return res.status(400).json({ error: 'Message too long (max 500 chars)' });
    }

    const mRes = await query('SELECT id FROM matches WHERE id = $1', [matchId]);
    if (mRes.rows.length === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }

    // Rate limit: 5 messages per 10 seconds
    const rl = await checkChatRateLimit(req.user.id, matchId, 5, 10000);
    if (!rl.allowed) {
      return res.status(429).json({
        error: 'Rate limit exceeded: max 5 messages per 10 seconds',
        retryAfterMs: rl.retryAfterMs,
      });
    }

    // AI moderation: block abuse with HTTP 422
    const mod = await moderateChat(text);
    if (!mod.allowed) {
      return res.status(422).json({ error: mod.reason || 'Message blocked by moderation' });
    }

    const insertRes = await query(
      `INSERT INTO chat_messages (match_id, user_id, user_name, text)
       VALUES ($1, $2, $3, $4)
       RETURNING id, match_id, user_id, user_name, text, created_at`,
      [matchId, req.user.id, req.user.name, text]
    );
    const msg = insertRes.rows[0];

    await wsHub.publish(matchId, {
      type: 'chat',
      message: msg,
    });

    res.status(201).json({ message: msg });
  } catch (err) {
    console.error('[Chat]', err);
    res.status(500).json({ error: 'Could not send chat message. Please try again.' });
  }
});

// DELETE /api/matches/:id/chat/:msgId (Admin only)
router.delete('/:id/chat/:msgId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const matchId = req.params.id;
    const msgId = Number(req.params.msgId);
    if (!Number.isInteger(msgId) || msgId <= 0) {
      return res.status(400).json({ error: 'Invalid message id' });
    }

    const delRes = await query(
      'DELETE FROM chat_messages WHERE id = $1 AND match_id = $2 RETURNING id',
      [msgId, matchId]
    );
    if (delRes.rows.length === 0) {
      return res.status(404).json({ error: 'Message not found' });
    }

    await wsHub.publish(matchId, {
      type: 'chat_deleted',
      messageId: msgId,
    });

    res.json({ deleted: true, id: msgId });
  } catch (err) {
    console.error('[ChatDelete]', err);
    res.status(500).json({ error: 'Could not delete chat message.' });
  }
});

const askLimiter = rateLimitByIp('ask', 20, 60000);

// POST /api/matches/:id/ask { question } (M6b)
router.post('/:id/ask', askLimiter, async (req, res) => {
  try {
    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'question is required' });
    }
    if (question.length > 500) {
      return res.status(400).json({ error: 'Question too long (max 500 chars)' });
    }

    const ctx = await getMatchContextForAsk(req.params.id);
    if (!ctx) return res.status(404).json({ error: 'Match not found' });

    const answer = await askTheMatch(question, ctx);
    res.json({ answer });
  } catch (err) {
    console.error('[Chat]', err);
    res.status(500).json({ error: 'Could not send chat message. Please try again.' });
  }
});

// POST /api/matches/:id/simulate (Admin only)
router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
  try {
    const matchId = req.params.id;
    const action = req.body?.action || 'step';

    if (action === 'start') {
      simulator.startLoop(matchId);
      return res.json({ status: 'started', matchId });
    }
    if (action === 'stop') {
      simulator.stopLoop(matchId);
      return res.json({ status: 'stopped', matchId });
    }
    if (action === 'reset' && matchId === 'demo') {
      await simulator.resetDemoMatch();
      return res.json({ status: 'reset', matchId });
    }

    const outcome = await simulator.stepMatch(matchId, req.body?.delivery || null);
    return res.json({ status: 'ok', ...outcome });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;

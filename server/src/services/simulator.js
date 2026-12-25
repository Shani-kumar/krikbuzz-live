import { query } from '../db/index.js';
import { config } from '../config.js';
import { recordBall, serializeMatch, TEAM_LINEUPS } from './matchEngine.js';
import { wsHub } from './wsHub.js';

const BOWLERS = {
  Australia: ['Mitchell Starc', 'Pat Cummins', 'Josh Hazlewood', 'Adam Zampa', 'Glenn Maxwell', 'Marcus Stoinis'],
  India: ['Jasprit Bumrah', 'Arshdeep Singh', 'Hardik Pandya', 'Kuldeep Yadav', 'Ravindra Jadeja', 'Axar Patel'],
};

class MatchSimulator {
  constructor() {
    this.timers = new Map();
    this.stateByMatch = new Map();
  }

  _getOrInitState(match) {
    const existing = this.stateByMatch.get(match.id);
    if (existing && existing.innings === match.current_innings) {
      return existing;
    }
    const battingLineup = TEAM_LINEUPS[match.batting_team] || TEAM_LINEUPS.India;
    const bowlingLineup = BOWLERS[match.bowling_team] || BOWLERS.Australia;
    const state = {
      innings: match.current_innings,
      strikerIdx: 0,
      nonStrikerIdx: 1,
      nextBatterIdx: 2,
      bowlerIdx: 0,
      lastLegalBalls: match.current_innings === 1 ? match.innings1_legal_balls : match.innings2_legal_balls,
      battingLineup,
      bowlingLineup,
    };
    this.stateByMatch.set(match.id, state);
    return state;
  }

  _pickRealisticDelivery(state) {
    const striker = state.battingLineup[state.strikerIdx] || 'Batter 1';
    const nonStriker = state.battingLineup[state.nonStrikerIdx] || 'Batter 2';
    const bowler = state.bowlingLineup[state.bowlerIdx % state.bowlingLineup.length];

    const r = Math.random();
    let runs = 0;
    let extras = 0;
    let extraType = null;
    let isWicket = false;
    let wicketType = null;
    let dismissedPlayer = null;

    if (r < 0.045) {
      // Wicket (~4.5%)
      isWicket = true;
      const types = ['caught', 'bowled', 'lbw', 'caught behind'];
      wicketType = types[Math.floor(Math.random() * types.length)];
      dismissedPlayer = striker;
    } else if (r < 0.08) {
      // Wide
      extraType = 'wide';
      extras = 1;
    } else if (r < 0.10) {
      // No ball
      extraType = 'noball';
      extras = 1;
      runs = Math.random() < 0.4 ? 4 : 1;
    } else if (r < 0.36) {
      runs = 0;
    } else if (r < 0.68) {
      runs = 1;
    } else if (r < 0.78) {
      runs = 2;
    } else if (r < 0.91) {
      runs = 4;
    } else {
      runs = 6;
    }

    return {
      batsman: striker,
      nonStriker,
      bowler,
      runs,
      extras,
      extraType,
      isWicket,
      wicketType,
      dismissedPlayer,
    };
  }

  _advanceState(state, delivery, newLegalBalls) {
    if (delivery.isWicket) {
      if (state.nextBatterIdx < state.battingLineup.length) {
        state.strikerIdx = state.nextBatterIdx;
        state.nextBatterIdx += 1;
      }
    } else if (delivery.runs % 2 === 1) {
      const tmp = state.strikerIdx;
      state.strikerIdx = state.nonStrikerIdx;
      state.nonStrikerIdx = tmp;
    }

    // End of over: swap strike and change bowler
    if (newLegalBalls > state.lastLegalBalls && newLegalBalls % 6 === 0) {
      const tmp = state.strikerIdx;
      state.strikerIdx = state.nonStrikerIdx;
      state.nonStrikerIdx = tmp;
      state.bowlerIdx += 1;
    }
    state.lastLegalBalls = newLegalBalls;
  }

  async stepMatch(matchId, customDelivery = null) {
    const res = await query('SELECT * FROM matches WHERE id = $1', [matchId]);
    if (res.rows.length === 0) throw new Error(`Match ${matchId} not found`);
    let match = res.rows[0];

    if (match.status === 'completed') {
      if (matchId === 'demo') {
        await this.resetDemoMatch();
        const refreshed = await query('SELECT * FROM matches WHERE id = $1', ['demo']);
        match = refreshed.rows[0];
      } else {
        return null;
      }
    }

    const state = this._getOrInitState(match);
    const delivery = customDelivery && customDelivery.batsman
      ? customDelivery
      : this._pickRealisticDelivery(state);

    const outcome = await recordBall(matchId, delivery);
    const updatedMatch = outcome.match;
    this._advanceState(state, delivery, updatedMatch.legalBalls);

    return outcome;
  }

  async resetDemoMatch() {
    await query('DELETE FROM balls WHERE match_id = $1', ['demo']);
    await query('DELETE FROM innings_summaries WHERE match_id = $1', ['demo']);
    await query('DELETE FROM predictions WHERE match_id = $1', ['demo']);
    await query(
      `UPDATE matches SET
        status = 'live',
        current_innings = 1,
        batting_team = team_a,
        bowling_team = team_b,
        innings1_runs = 0,
        innings1_wickets = 0,
        innings1_legal_balls = 0,
        innings2_runs = 0,
        innings2_wickets = 0,
        innings2_legal_balls = 0,
        target = NULL,
        last_seq = 0,
        result_text = NULL
      WHERE id = 'demo'`
    );
    this.stateByMatch.delete('demo');
    const res = await query('SELECT * FROM matches WHERE id = $1', ['demo']);
    await wsHub.publish('demo', {
      type: 'match_reset',
      match: serializeMatch(res.rows[0]),
    });
  }

  startLoop(matchId = 'demo', intervalMs = config.simulatorIntervalMs) {
    if (this.timers.has(matchId)) return;
    const timer = setInterval(() => {
      this.stepMatch(matchId).catch((err) => {
        console.error(`[Simulator:${matchId}] error:`, err.message);
      });
    }, intervalMs);
    timer.unref?.();
    this.timers.set(matchId, timer);
  }

  stopLoop(matchId = 'demo') {
    const timer = this.timers.get(matchId);
    if (timer) {
      clearInterval(timer);
      this.timers.delete(matchId);
    }
  }

  stopAll() {
    for (const id of this.timers.keys()) {
      this.stopLoop(id);
    }
  }
}

export const simulator = new MatchSimulator();

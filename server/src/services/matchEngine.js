import { query, withTransaction } from '../db/index.js';
import { wsHub, formatBallEvent } from './wsHub.js';
import {
  deterministicCommentary,
  generateBallCommentary,
  generateInningsSummary,
} from './ai.js';

export const BUCKETS = ['0-5', '6-10', '11+'];

export const TEAM_LINEUPS = {
  India: [
    'Rohit Sharma',
    'Yashasvi Jaiswal',
    'Virat Kohli',
    'Suryakumar Yadav',
    'Rishabh Pant',
    'Hardik Pandya',
    'Ravindra Jadeja',
    'Axar Patel',
    'Kuldeep Yadav',
    'Jasprit Bumrah',
    'Arshdeep Singh',
  ],
  Australia: [
    'Travis Head',
    'Mitchell Marsh',
    'Steve Smith',
    'Glenn Maxwell',
    'Josh Inglis',
    'Marcus Stoinis',
    'Tim David',
    'Pat Cummins',
    'Mitchell Starc',
    'Adam Zampa',
    'Josh Hazlewood',
  ],
};

export function formatOvers(legalBalls) {
  const b = Number(legalBalls || 0);
  const overs = Math.floor(b / 6);
  const rem = b % 6;
  return `${overs}.${rem}`;
}

export function calcRunRate(runs, legalBalls) {
  const b = Number(legalBalls || 0);
  if (b === 0) return '0.00';
  return ((Number(runs || 0) * 6) / b).toFixed(2);
}

export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scoreBucketPrediction(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  if (predictedBucket === actualBucket) return 10;
  const predIdx = BUCKETS.indexOf(predictedBucket);
  const actualIdx = BUCKETS.indexOf(actualBucket);
  if (Math.abs(predIdx - actualIdx) === 1) return 3;
  return 0;
}

export function serializeMatch(row) {
  const inn1 = {
    runs: Number(row.innings1_runs),
    wickets: Number(row.innings1_wickets),
    legalBalls: Number(row.innings1_legal_balls),
    overs: formatOvers(row.innings1_legal_balls),
    runRate: calcRunRate(row.innings1_runs, row.innings1_legal_balls),
  };
  const inn2 = {
    runs: Number(row.innings2_runs),
    wickets: Number(row.innings2_wickets),
    legalBalls: Number(row.innings2_legal_balls),
    overs: formatOvers(row.innings2_legal_balls),
    runRate: calcRunRate(row.innings2_runs, row.innings2_legal_balls),
  };
  const current = Number(row.current_innings) === 2 ? inn2 : inn1;

  return {
    id: row.id,
    title: row.title,
    teamA: row.team_a,
    teamB: row.team_b,
    teamAShort: row.team_a_short,
    teamBShort: row.team_b_short,
    status: row.status,
    currentInnings: Number(row.current_innings),
    maxOvers: Number(row.max_overs),
    battingTeam: row.batting_team,
    bowlingTeam: row.bowling_team,
    target: row.target ? Number(row.target) : null,
    lastSeq: Number(row.last_seq),
    resultText: row.result_text,
    runs: current.runs,
    wickets: current.wickets,
    legalBalls: current.legalBalls,
    overs: current.overs,
    runRate: current.runRate,
    currentOver: Math.floor(current.legalBalls / 6) + 1,
    innings1: inn1,
    innings2: inn2,
    playingXI: {
      [row.team_a]: TEAM_LINEUPS[row.team_a] || [],
      [row.team_b]: TEAM_LINEUPS[row.team_b] || [],
    },
  };
}

/**
 * Records a delivery atomically, updates scoreboard, broadcasts via WS immediately,
 * scores over predictions if over completed, and triggers non-blocking AI commentary.
 */
export async function recordBall(matchId, delivery) {
  const {
    batsman,
    nonStriker,
    bowler,
    runs = 0,
    extras = 0,
    extraType = null,
    isWicket = false,
    wicketType = null,
    dismissedPlayer = null,
    commentary: customCommentary = null,
  } = delivery;

  const isLegal = extraType !== 'wide' && extraType !== 'noball';

  const result = await withTransaction(async (client) => {
    const mRes = await client.query('SELECT * FROM matches WHERE id = $1', [matchId]);
    if (mRes.rows.length === 0) {
      throw new Error(`Match ${matchId} not found`);
    }
    const match = mRes.rows[0];
    if (match.status === 'completed') {
      throw new Error(`Match ${matchId} is already completed`);
    }

    const innings = Number(match.current_innings);
    const prevRuns = innings === 1 ? Number(match.innings1_runs) : Number(match.innings2_runs);
    const prevWickets = innings === 1 ? Number(match.innings1_wickets) : Number(match.innings2_wickets);
    const prevLegalBalls = innings === 1 ? Number(match.innings1_legal_balls) : Number(match.innings2_legal_balls);

    const overNum = Math.floor(prevLegalBalls / 6) + 1;
    const ballInOver = isLegal ? (prevLegalBalls % 6) + 1 : (prevLegalBalls % 6) + 1;
    const newRuns = prevRuns + Number(runs) + Number(extras);
    const newWickets = prevWickets + (isWicket ? 1 : 0);
    const newLegalBalls = prevLegalBalls + (isLegal ? 1 : 0);
    const nextSeq = Number(match.last_seq) + 1;

    const initialCommentary =
      customCommentary ||
      deterministicCommentary({
        bowler,
        batsman,
        runs: Number(runs),
        extras: Number(extras),
        extra_type: extraType,
        is_wicket: isWicket,
        wicket_type: wicketType,
      });

    const insertRes = await client.query(
      `INSERT INTO balls (
        match_id, seq, innings, over_num, ball_in_over,
        batsman, non_striker, bowler, runs, extras, extra_type,
        is_legal, is_wicket, wicket_type, dismissed_player,
        commentary, total_runs, total_wickets, total_legal_balls
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
      RETURNING *`,
      [
        matchId,
        nextSeq,
        innings,
        overNum,
        ballInOver,
        batsman,
        nonStriker,
        bowler,
        Number(runs),
        Number(extras),
        extraType,
        isLegal,
        isWicket,
        wicketType,
        dismissedPlayer,
        initialCommentary,
        newRuns,
        newWickets,
        newLegalBalls,
      ]
    );
    const ballRow = insertRes.rows[0];

    let nextStatus = 'live';
    let nextInnings = innings;
    let nextBatting = match.batting_team;
    let nextBowling = match.bowling_team;
    let target = match.target;
    let resultText = match.result_text;
    let inningsEnded = false;

    const maxLegalBalls = Number(match.max_overs) * 6;
    const isAllOut = newWickets >= 10;
    const isOversDone = newLegalBalls >= maxLegalBalls;
    const isTargetChased = innings === 2 && target && newRuns >= Number(target);

    if (innings === 1 && (isAllOut || isOversDone)) {
      inningsEnded = true;
      nextInnings = 2;
      target = newRuns + 1;
      nextBatting = match.team_b;
      nextBowling = match.team_a;
    } else if (innings === 2 && (isAllOut || isOversDone || isTargetChased)) {
      inningsEnded = true;
      nextStatus = 'completed';
      if (isTargetChased) {
        const wicketsLeft = 10 - newWickets;
        resultText = `${match.team_b} won by ${wicketsLeft} wicket${wicketsLeft !== 1 ? 's' : ''}`;
      } else if (newRuns === Number(match.innings1_runs)) {
        resultText = 'Match Tied!';
      } else {
        const margin = Number(match.innings1_runs) - newRuns;
        resultText = `${match.team_a} won by ${margin} run${margin !== 1 ? 's' : ''}`;
      }
    }

    const updateColPrefix = innings === 1 ? 'innings1' : 'innings2';
    const updatedMatchRes = await client.query(
      `UPDATE matches SET
        ${updateColPrefix}_runs = $1,
        ${updateColPrefix}_wickets = $2,
        ${updateColPrefix}_legal_balls = $3,
        last_seq = $4,
        status = $5,
        current_innings = $6,
        batting_team = $7,
        bowling_team = $8,
        target = $9,
        result_text = $10
      WHERE id = $11
      RETURNING *`,
      [
        newRuns,
        newWickets,
        newLegalBalls,
        nextSeq,
        nextStatus,
        nextInnings,
        nextBatting,
        nextBowling,
        target,
        resultText,
        matchId,
      ]
    );

    const overCompleted = isLegal && newLegalBalls > 0 && newLegalBalls % 6 === 0;

    return {
      ballRow,
      matchRow: updatedMatchRes.rows[0],
      innings,
      overNum,
      overCompleted,
      inningsEnded,
      inningsScore: {
        runs: newRuns,
        wickets: newWickets,
        overs: formatOvers(newLegalBalls),
        runRate: calcRunRate(newRuns, newLegalBalls),
      },
      endedTeam: innings === 1 ? match.team_a : match.team_b,
    };
  });

  // Broadcast live ball immediately (M3: <1s fan-out)
  const ballEvent = formatBallEvent(result.ballRow);
  await wsHub.publish(matchId, ballEvent);

  // Also publish lightweight match state update
  await wsHub.publish(matchId, {
    type: 'match_update',
    match: serializeMatch(result.matchRow),
  });

  // M6(a): Non-blocking AI commentary enrichment (never blocks live feed)
  if (!customCommentary) {
    generateBallCommentary(result.ballRow, result.matchRow)
      .then(async (aiText) => {
        if (aiText && aiText !== result.ballRow.commentary) {
          await query('UPDATE balls SET commentary = $1 WHERE id = $2', [aiText, result.ballRow.id]);
          await wsHub.publish(matchId, {
            type: 'commentary_update',
            matchId,
            seq: Number(result.ballRow.seq),
            commentary: aiText,
          });
        }
      })
      .catch(() => {});
  }

  // M4: Score predictions when an over completes
  if (result.overCompleted) {
    await scoreOverPredictions(matchId, result.innings, result.overNum);
  }

  // G2: Generate AI innings summary when an innings ends
  if (result.inningsEnded) {
    generateAndStoreInningsSummary(
      matchId,
      result.innings,
      result.endedTeam,
      result.inningsScore
    ).catch(() => {});
  }

  return {
    ball: ballEvent,
    match: serializeMatch(result.matchRow),
  };
}

export async function scoreOverPredictions(matchId, innings, overNum) {
  const sumRes = await query(
    `SELECT COALESCE(SUM(runs + extras), 0) AS total_over_runs
     FROM balls
     WHERE match_id = $1 AND innings = $2 AND over_num = $3`,
    [matchId, innings, overNum]
  );
  const actualRuns = Number(sumRes.rows[0]?.total_over_runs || 0);
  const actualBucket = getBucketForRuns(actualRuns);

  const predRes = await query(
    `SELECT id, user_id, bucket FROM predictions
     WHERE match_id = $1 AND innings = $2 AND over_num = $3 AND scored = FALSE`,
    [matchId, innings, overNum]
  );

  for (const pred of predRes.rows) {
    const points = scoreBucketPrediction(pred.bucket, actualRuns);
    await query(
      `UPDATE predictions
       SET points_awarded = $1, actual_runs = $2, scored = TRUE
       WHERE id = $3`,
      [points, actualRuns, pred.id]
    );
  }

  await wsHub.publish(matchId, {
    type: 'prediction_scored',
    matchId,
    innings,
    over: overNum,
    actualRuns,
    actualBucket,
  });
}

async function generateAndStoreInningsSummary(matchId, innings, teamName, scoreData) {
  const ctx = await getMatchContextForAsk(matchId, innings);
  const summaryObj = await generateInningsSummary(
    innings,
    teamName,
    scoreData,
    ctx.battingStats,
    ctx.bowlingStats
  );

  await query(
    `INSERT INTO innings_summaries (match_id, innings, summary, highlights_json)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (match_id, innings) DO UPDATE SET summary = $3, highlights_json = $4`,
    [matchId, innings, summaryObj.summary, JSON.stringify(summaryObj.highlights)]
  );

  await wsHub.publish(matchId, {
    type: 'innings_summary',
    matchId,
    innings,
    teamName,
    ...summaryObj,
  });
}

/**
 * Aggregates grounded batting, bowling, and recent ball stats from SQL for "Ask the match" (M6b).
 */
export async function getMatchContextForAsk(matchId, filterInnings = null) {
  const mRes = await query('SELECT * FROM matches WHERE id = $1', [matchId]);
  if (mRes.rows.length === 0) return null;
  const match = serializeMatch(mRes.rows[0]);

  const ballsQuery = filterInnings
    ? 'SELECT * FROM balls WHERE match_id = $1 AND innings = $2 ORDER BY seq ASC'
    : 'SELECT * FROM balls WHERE match_id = $1 ORDER BY seq ASC';
  const ballsParams = filterInnings ? [matchId, filterInnings] : [matchId];
  const { rows: balls } = await query(ballsQuery, ballsParams);

  const batters = new Map();
  const bowlers = new Map();

  for (const b of balls) {
    // Batting stats
    if (!batters.has(b.batsman)) {
      batters.set(b.batsman, { batsman: b.batsman, runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
    }
    const bat = batters.get(b.batsman);
    bat.runs += Number(b.runs);
    if (b.extra_type !== 'wide') bat.balls += 1;
    if (Number(b.runs) === 4) bat.fours += 1;
    if (Number(b.runs) === 6) bat.sixes += 1;
    if (b.is_wicket && b.dismissed_player === b.batsman) bat.out = true;

    // Bowling stats
    if (!bowlers.has(b.bowler)) {
      bowlers.set(b.bowler, { bowler: b.bowler, runs: 0, legalBalls: 0, wickets: 0 });
    }
    const bowl = bowlers.get(b.bowler);
    bowl.runs += Number(b.runs) + (b.extra_type === 'wide' || b.extra_type === 'noball' ? Number(b.extras) : 0);
    if (b.is_legal) bowl.legalBalls += 1;
    if (b.is_wicket && b.wicket_type !== 'run out') bowl.wickets += 1;
  }

  const battingStats = Array.from(batters.values()).sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const bowlingStats = Array.from(bowlers.values())
    .map((b) => ({
      bowler: b.bowler,
      wickets: b.wickets,
      runs: b.runs,
      overs: formatOvers(b.legalBalls),
    }))
    .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);

  const totalFours = balls.filter((b) => Number(b.runs) === 4).length;
  const totalSixes = balls.filter((b) => Number(b.runs) === 6).length;
  const totalExtras = balls.reduce((sum, b) => sum + Number(b.extras || 0), 0);
  const wicketsList = balls
    .filter((b) => b.is_wicket)
    .map((b) => ({
      innings: Number(b.innings),
      over: `${b.over_num}.${b.ball_in_over}`,
      batsman: b.dismissed_player || b.batsman,
      bowler: b.bowler,
      wicketType: b.wicket_type || 'out',
      scoreAtFall: `${b.total_runs}/${b.total_wickets}`,
    }));

  const playingXI = {
    [match.teamA]: TEAM_LINEUPS[match.teamA] || [],
    [match.teamB]: TEAM_LINEUPS[match.teamB] || [],
  };

  return {
    match,
    playingXI,
    totalBallsRecorded: balls.length,
    totalFours,
    totalSixes,
    totalExtras,
    wicketsList,
    battingStats,
    bowlingStats,
    recentBalls: balls.slice(-8).map((b) => ({
      seq: b.seq,
      over_num: b.over_num,
      ball_in_over: b.ball_in_over,
      batsman: b.batsman,
      non_striker: b.non_striker,
      bowler: b.bowler,
      runs: b.runs,
      extras: b.extras,
      is_wicket: b.is_wicket,
      commentary: b.commentary,
    })),
  };
}

/**
 * Builds Google/Cricbuzz-style innings-wise batting & bowling scorecards.
 */
export async function getFullScorecard(matchId) {
  const mRes = await query('SELECT * FROM matches WHERE id = $1', [matchId]);
  if (mRes.rows.length === 0) return null;
  const match = serializeMatch(mRes.rows[0]);

  const { rows: balls } = await query(
    'SELECT * FROM balls WHERE match_id = $1 ORDER BY seq ASC',
    [matchId]
  );

  const buildInningsCard = (inningsNum, battingTeamName, bowlingTeamName, scoreSummary) => {
    const innBalls = balls.filter((b) => Number(b.innings) === inningsNum);
    const battersMap = new Map();
    const bowlersMap = new Map();
    let extras = 0;

    const ensureBatter = (name) => {
      if (!name) return null;
      if (!battersMap.has(name)) {
        battersMap.set(name, {
          name,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          out: false,
          dismissalText: 'not out',
        });
      }
      return battersMap.get(name);
    };

    for (const b of innBalls) {
      extras += Number(b.extras || 0);
      const bat = ensureBatter(b.batsman);
      ensureBatter(b.non_striker);

      if (bat) {
        bat.runs += Number(b.runs || 0);
        if (b.extra_type !== 'wide') bat.balls += 1;
        if (Number(b.runs) === 4) bat.fours += 1;
        if (Number(b.runs) === 6) bat.sixes += 1;
      }

      if (b.is_wicket) {
        const dismissed = ensureBatter(b.dismissed_player || b.batsman);
        if (dismissed) {
          dismissed.out = true;
          dismissed.dismissalText =
            b.wicket_type === 'bowled'
              ? `b ${b.bowler}`
              : b.wicket_type === 'lbw'
                ? `lbw b ${b.bowler}`
                : `${b.wicket_type || 'out'} b ${b.bowler}`;
        }
      }

      if (!bowlersMap.has(b.bowler)) {
        bowlersMap.set(b.bowler, { name: b.bowler, runs: 0, legalBalls: 0, wickets: 0 });
      }
      const bowl = bowlersMap.get(b.bowler);
      bowl.runs +=
        Number(b.runs || 0) +
        (b.extra_type === 'wide' || b.extra_type === 'noball' ? Number(b.extras || 0) : 0);
      if (b.is_legal) bowl.legalBalls += 1;
      if (b.is_wicket && b.wicket_type !== 'run out') bowl.wickets += 1;
    }

    const batters = Array.from(battersMap.values()).map((bat) => ({
      ...bat,
      sr: bat.balls > 0 ? ((bat.runs / bat.balls) * 100).toFixed(1) : '0.0',
    }));

    const squad = TEAM_LINEUPS[battingTeamName] || [];
    const battedNames = new Set(batters.map((b) => b.name));
    const yetToBat = squad.filter((name) => !battedNames.has(name));

    const bowlers = Array.from(bowlersMap.values()).map((bw) => ({
      name: bw.name,
      overs: formatOvers(bw.legalBalls),
      runs: bw.runs,
      wickets: bw.wickets,
      econ: bw.legalBalls > 0 ? ((bw.runs * 6) / bw.legalBalls).toFixed(2) : '0.00',
    }));

    return {
      innings: inningsNum,
      battingTeam: battingTeamName,
      bowlingTeam: bowlingTeamName,
      total: scoreSummary,
      extras,
      batters,
      yetToBat,
      bowlers,
    };
  };

  return {
    innings1: buildInningsCard(1, match.teamA, match.teamB, match.innings1),
    innings2: buildInningsCard(2, match.teamB, match.teamA, match.innings2),
  };
}

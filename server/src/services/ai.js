import { config } from '../config.js';

const ABUSIVE_PATTERNS = [
  /\b(fuck|shit|bitch|asshole|bastard|dick|cunt|slut|whore|motherfucker|mc|bc|chutiya|madarchod|behenchod|bsdk|bhosdike|gandu|harami|kamina|lauda|loda|chut)\b/i,
  /\b(kill yourself|kys|die idiot|hate you all|scam link)\b/i,
];

function normalizeForModeration(text) {
  return text
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[3]/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/[0]/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/[7]/g, 't')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/(.)\1{2,}/g, '$1$1');
}

async function callGroq(systemPrompt, userPrompt, timeoutMs = 4000) {
  if (!config.groqApiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.groqApiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        temperature: 0.3,
        max_tokens: 250,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateBallCommentary(ball, match) {
  const ballFact = {
    over: `${ball.over_num}.${ball.ball_in_over}`,
    bowler: ball.bowler,
    batsman: ball.batsman,
    runs: ball.runs,
    extras: ball.extras,
    extraType: ball.extra_type,
    isWicket: ball.is_wicket,
    wicketType: ball.wicket_type,
    dismissedPlayer: ball.dismissed_player,
    score: `${ball.total_runs}/${ball.total_wickets}`,
    battingTeam: match.batting_team,
  };

  const text = await callGroq(
    'You are a live cricket commentator. Write exactly one short sentence (max 22 words) describing only the delivery JSON provided. Never invent player stats, speeds, or facts not in the JSON.',
    JSON.stringify(ballFact),
    2500
  );

  if (text) return text.replace(/\n+/g, ' ').trim();
  return deterministicCommentary(ball);
}

export function deterministicCommentary(ball) {
  const { bowler, batsman, runs, extras, extra_type, is_wicket, wicket_type } = ball;
  if (is_wicket) {
    return `OUT! ${bowler} strikes — ${batsman} is ${wicket_type || 'dismissed'}.`;
  }
  if (extra_type === 'wide') {
    return `Wide ball from ${bowler}, ${extras} extra run${extras > 1 ? 's' : ''} added.`;
  }
  if (extra_type === 'noball') {
    return `No-ball by ${bowler}! Free hit coming up after ${runs + extras} run${runs + extras !== 1 ? 's' : ''}.`;
  }
  if (runs === 6) {
    return `SIX! ${batsman} sends ${bowler} over the boundary!`;
  }
  if (runs === 4) {
    return `FOUR! ${batsman} drives ${bowler} to the fence.`;
  }
  if (runs === 0) {
    return `Dot ball, tight line from ${bowler} to ${batsman}.`;
  }
  return `${batsman} takes ${runs} run${runs > 1 ? 's' : ''} off ${bowler}.`;
}

export async function moderateChat(text) {
  const cleaned = (text || '').trim();
  if (!cleaned) {
    return { allowed: false, reason: 'Message cannot be empty' };
  }
  if (/https?:\/\/|t\.me\/|wa\.me\//i.test(cleaned)) {
    return { allowed: false, reason: 'Links are not allowed in fan chat' };
  }
  const normalized = normalizeForModeration(cleaned);
  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(cleaned) || pattern.test(normalized)) {
      return { allowed: false, reason: 'Message blocked by moderation for abusive language' };
    }
  }

  const verdict = await callGroq(
    'You are a chat moderator for a cricket match. Reply only with "ALLOW" or "BLOCK: <short reason>" if the message contains hate speech, slurs, harassment, threats, or explicit abuse.',
    cleaned,
    2000
  );

  if (verdict && verdict.toUpperCase().startsWith('BLOCK')) {
    return {
      allowed: false,
      reason: verdict.replace(/^BLOCK:\s*/i, '') || 'Message blocked by moderation',
    };
  }

  return { allowed: true };
}

export async function askTheMatch(question, matchContext) {
  const q = (question || '').trim();
  if (!q) {
    return 'Please ask a question about the current match.';
  }

  const systemPrompt = [
    'Answer the user question using ONLY the JSON match data provided.',
    'Never invent, estimate, or guess any number, player name, or stat not in the JSON.',
    'If the data has 0 balls bowled for a requested stat, say no deliveries are recorded yet.',
    'If the question asks about something outside this match data, politely refuse and state what data is available.',
    'Keep the answer to 1-3 sentences.',
  ].join('\n');

  const answer = await callGroq(
    systemPrompt,
    `MATCH DATA:\n${JSON.stringify(matchContext)}\n\nQUESTION: ${q}`,
    4500
  );

  if (answer) return answer;
  return deterministicAskTheMatch(q, matchContext);
}

function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

function findMentionedPlayer(questionLower, allPlayers) {
  const words = questionLower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 4);

  // Exact match first
  const exact = allPlayers.find((p) => {
    const parts = p.name.toLowerCase().split(/\s+/);
    return questionLower.includes(p.name.toLowerCase()) || parts.some((part) => part.length >= 4 && words.includes(part));
  });
  if (exact) return exact;

  // Fuzzy match (handles typos like "bumrha" -> "bumrah", "kholi" -> "kohli")
  let best = null;
  let bestDist = Infinity;
  for (const p of allPlayers) {
    const parts = p.name.toLowerCase().split(/\s+/).filter((part) => part.length >= 4);
    for (const part of parts) {
      for (const word of words) {
        const dist = editDistance(word, part);
        const maxAllowed = part.length >= 5 ? 2 : 1;
        if (dist <= maxAllowed && dist < bestDist) {
          bestDist = dist;
          best = p;
        }
      }
    }
  }
  return best;
}

export function deterministicAskTheMatch(question, ctx) {
  const q = question.toLowerCase();
  const { match, playingXI, battingStats, bowlingStats, recentBalls, totalFours, totalSixes, totalExtras, wicketsList } = ctx;

  // Check if user is asking about a specific player in the squads (with typo tolerance)
  const allPlayers = [
    ...(playingXI?.[match.teamA] || []).map((name) => ({ name, team: match.teamA })),
    ...(playingXI?.[match.teamB] || []).map((name) => ({ name, team: match.teamB })),
  ];
  const matchedPlayer = findMentionedPlayer(q, allPlayers);

  if (q.includes('playing 11') || q.includes('playing xi') || q.includes('squad') || q.includes('lineup') || q.includes('players')) {
    if (matchedPlayer) {
      return `Yes, ${matchedPlayer.name} is in the ${matchedPlayer.team} Playing XI.`;
    }
    const teamAPlayers = playingXI?.[match.teamA] || [];
    const teamBPlayers = playingXI?.[match.teamB] || [];
    if (q.includes(match.teamA.toLowerCase()) || q.includes('indian')) {
      return `${match.teamA} Playing XI: ${teamAPlayers.join(', ')}.`;
    }
    if (q.includes(match.teamB.toLowerCase()) || q.includes('australian')) {
      return `${match.teamB} Playing XI: ${teamBPlayers.join(', ')}.`;
    }
    return `${match.teamA} XI: ${teamAPlayers.join(', ')}. ${match.teamB} XI: ${teamBPlayers.join(', ')}.`;
  }

  if (matchedPlayer) {
    const bat = battingStats.find((b) => b.batsman === matchedPlayer.name);
    const bowl = bowlingStats.find((b) => b.bowler === matchedPlayer.name);
    if (bat && bowl) {
      return `${matchedPlayer.name} (${matchedPlayer.team}): ${bat.runs} runs (${bat.balls}b, ${bat.fours}x4, ${bat.sixes}x6) with the bat, and ${bowl.wickets}/${bowl.runs} in ${bowl.overs} overs with the ball.`;
    }
    if (bat) {
      return `${matchedPlayer.name} (${matchedPlayer.team}) has scored ${bat.runs} runs off ${bat.balls} balls (${bat.fours} fours, ${bat.sixes} sixes)${bat.out ? ' (out)' : ' (not out)'}.`;
    }
    if (bowl) {
      return `${matchedPlayer.name} (${matchedPlayer.team}) has bowled ${bowl.overs} overs for ${bowl.runs} runs and ${bowl.wickets} wicket${bowl.wickets !== 1 ? 's' : ''}.`;
    }
    return `${matchedPlayer.name} is in the ${matchedPlayer.team} Playing XI, and hasn't batted or bowled yet.`;
  }

  if (q.includes('team') || q.includes('who is playing') || q.includes('versus') || q.includes('vs')) {
    return `${match.title}: ${match.teamA} vs ${match.teamB}. Currently ${match.battingTeam} is batting against ${match.bowlingTeam} in Innings ${match.currentInnings}.`;
  }

  if (ctx.totalBallsRecorded === 0) {
    if (q.includes('score') || q.includes('top') || q.includes('wicket') || q.includes('run')) {
      return `No deliveries have been bowled yet in ${match.title}. Current score is 0/0 (0.0 overs).`;
    }
  }

  if (q.includes('top scorer') || q.includes('highest run') || q.includes('most runs') || q.includes('leading batter')) {
    if (!battingStats.length) {
      return 'No batting data is recorded yet for this match.';
    }
    const top = battingStats[0];
    return `${top.batsman} is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes).`;
  }

  if (q.includes('most wicket') || q.includes('top bowler') || q.includes('best bowler') || q.includes('leading wicket')) {
    if (!bowlingStats.length) {
      return 'No bowling data is recorded yet for this match.';
    }
    const top = bowlingStats[0];
    return `${top.bowler} leads the bowling with ${top.wickets} wicket${top.wickets !== 1 ? 's' : ''} for ${top.runs} runs in ${top.overs} overs.`;
  }

  if (q.includes('fall of wicket') || q.includes('who got out') || q.includes('dismissed')) {
    if (!wicketsList?.length) return 'No wickets have fallen yet in this match.';
    return `Wickets fallen (${wicketsList.length}): ${wicketsList.map((w) => `${w.batsman} (${w.wicketType} b ${w.bowler} at ${w.scoreAtFall})`).join('; ')}.`;
  }

  if (q.includes('six') || q.includes('four') || q.includes('boundar')) {
    return `Match boundaries so far: ${totalFours} four${totalFours !== 1 ? 's' : ''} and ${totalSixes} six${totalSixes !== 1 ? 'es' : ''}.`;
  }

  if (q.includes('extra') || q.includes('wide') || q.includes('no ball') || q.includes('noball')) {
    return `Total extras conceded so far: ${totalExtras} run${totalExtras !== 1 ? 's' : ''}.`;
  }

  if (q.includes('crease') || q.includes('currently batting') || q.includes('striker') || q.includes('who is bowling')) {
    if (!recentBalls.length) return 'No balls have been bowled yet.';
    const last = recentBalls[recentBalls.length - 1];
    return `On strike: ${last.batsman} (non-striker: ${last.non_striker || 'N/A'}), currently facing ${last.bowler}.`;
  }

  if (q.includes('run rate') || q.includes('crr')) {
    const inn = match.currentInnings === 2 ? match.innings2 : match.innings1;
    return `${match.battingTeam} has a current run rate of ${inn.runRate} (${inn.runs}/${inn.wickets} in ${inn.overs} overs).`;
  }

  if (q.includes('score') || q.includes('status') || q.includes('who is batting') || q.includes('target')) {
    const inn = match.currentInnings === 2 ? match.innings2 : match.innings1;
    const targetInfo = match.target ? ` Target is ${match.target}.` : '';
    return `${match.title}: ${match.battingTeam} is ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR ${inn.runRate}).${targetInfo}`;
  }

  if (q.includes('last ball') || q.includes('latest') || q.includes('recent')) {
    if (!recentBalls.length) return 'No balls have been bowled yet.';
    const last = recentBalls[recentBalls.length - 1];
    return `Last ball (${last.over_num}.${last.ball_in_over}): ${last.commentary}`;
  }

  return `I can only answer questions using the stored match data for ${match.title} (playing XI, live score, run rate, boundaries, extras, wickets, top scorers, top bowlers, and recent deliveries). I don't have data to answer "${question}".`;
}

export async function generateInningsSummary(innings, teamName, scoreData, battingStats, bowlingStats) {
  const payload = {
    innings,
    teamName,
    runs: scoreData.runs,
    wickets: scoreData.wickets,
    overs: scoreData.overs,
    runRate: scoreData.runRate,
    topBatters: battingStats.slice(0, 3),
    topBowlers: bowlingStats.slice(0, 3),
  };

  const raw = await callGroq(
    'Summarize this cricket innings in JSON format: {"summary": "<1 sentence>", "highlights": ["<h1 >", "<h2 >", "<h3 >"]}. Use only numbers from the input.',
    JSON.stringify(payload),
    4000
  );

  if (raw) {
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.summary && Array.isArray(parsed.highlights) && parsed.highlights.length >= 3) {
          return {
            summary: parsed.summary,
            highlights: parsed.highlights.slice(0, 3),
          };
        }
      }
    } catch {
      // Fallback below
    }
  }

  const topBat = battingStats[0];
  const topBowl = bowlingStats[0];
  return {
    summary: `${teamName} finished Innings ${innings} at ${scoreData.runs}/${scoreData.wickets} in ${scoreData.overs} overs (RR ${scoreData.runRate}).`,
    highlights: [
      `Team total: ${scoreData.runs}/${scoreData.wickets} in ${scoreData.overs} overs at ${scoreData.runRate} RPO.`,
      topBat
        ? `Top scorer: ${topBat.batsman} scored ${topBat.runs} (${topBat.balls}b, ${topBat.fours}x4, ${topBat.sixes}x6).`
        : `Batting innings completed for ${teamName}.`,
      topBowl
        ? `Best bowler: ${topBowl.bowler} took ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs.`
        : `Bowling unit wrapped up the innings.`,
    ],
  };
}

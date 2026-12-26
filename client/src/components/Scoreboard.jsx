import React, { useMemo } from 'react';
import { Wifi, WifiOff, RefreshCw, ClipboardList } from 'lucide-react';

function TeamCrest({ shortName, isBatting }) {
  const isInd = shortName === 'IND';
  const crestCls = isInd
    ? 'bg-blue-600 text-white ring-blue-200'
    : 'bg-amber-400 text-stone-950 ring-amber-200';

  return (
    <div
      className={`h-8 w-8 sm:h-10 sm:w-10 rounded-lg sm:rounded-xl font-black text-[11px] sm:text-xs tracking-wider flex items-center justify-center ring-2 shrink-0 ${crestCls} ${
        isBatting ? '' : 'opacity-80'
      }`}
    >
      {shortName}
    </div>
  );
}

function BallPill({ ball }) {
  let label = String(ball.runs + ball.extras);
  let style = 'bg-stone-100 text-stone-700 border-stone-200';

  if (ball.isWicket) {
    label = 'W';
    style = 'bg-rose-600 text-white border-rose-600 font-bold';
  } else if (ball.extraType === 'wide') {
    label = `${ball.extras}wd`;
    style = 'bg-amber-50 text-amber-800 border-amber-200';
  } else if (ball.extraType === 'noball') {
    label = `${ball.runs + ball.extras}nb`;
    style = 'bg-amber-50 text-amber-800 border-amber-200';
  } else if (ball.runs === 6) {
    label = '6';
    style = 'bg-amber-400 text-stone-950 border-amber-400 font-extrabold';
  } else if (ball.runs === 4) {
    label = '4';
    style = 'bg-blue-600 text-white border-blue-600 font-extrabold';
  } else if (ball.runs === 0) {
    label = '0';
    style = 'bg-stone-100 text-stone-500 border-stone-200';
  }

  return (
    <span
      className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full border px-2 text-xs font-semibold ${style}`}
      title={`Over ${ball.over}.${ball.ballInOver}: ${ball.commentary}`}
    >
      {label}
    </span>
  );
}

function computeCreaseStats(balls, innings, latestBall) {
  if (!latestBall) return null;
  const innBalls = balls.filter((b) => b.innings === innings);

  const getBatterStat = (name) => {
    let runs = 0;
    let faced = 0;
    let fours = 0;
    let sixes = 0;
    for (const b of innBalls) {
      if (b.batsman === name) {
        runs += Number(b.runs || 0);
        if (b.extraType !== 'wide') faced += 1;
        if (Number(b.runs) === 4) fours += 1;
        if (Number(b.runs) === 6) sixes += 1;
      }
    }
    const sr = faced > 0 ? ((runs / faced) * 100).toFixed(1) : '0.0';
    return { name, runs, balls: faced, fours, sixes, sr };
  };

  const getBowlerStat = (name) => {
    let runs = 0;
    let legal = 0;
    let wickets = 0;
    for (const b of innBalls) {
      if (b.bowler === name) {
        runs += Number(b.runs || 0) + (b.extraType === 'wide' || b.extraType === 'noball' ? Number(b.extras || 0) : 0);
        if (b.isLegal) legal += 1;
        if (b.isWicket && b.wicketType !== 'run out') wickets += 1;
      }
    }
    const overs = `${Math.floor(legal / 6)}.${legal % 6}`;
    const econ = legal > 0 ? ((runs * 6) / legal).toFixed(2) : '0.00';
    return { name, overs, runs, wickets, econ };
  };

  return {
    striker: getBatterStat(latestBall.batsman),
    nonStriker: latestBall.nonStriker ? getBatterStat(latestBall.nonStriker) : null,
    bowler: getBowlerStat(latestBall.bowler),
  };
}

function computeWinProbability(match) {
  if (!match) return { teamAPct: 50, teamBPct: 50 };

  if (match.status === 'completed') {
    if (match.innings2.runs >= (match.target || Infinity)) {
      return { teamAPct: 0, teamBPct: 100 };
    }
    if (match.innings2.runs === match.innings1.runs) {
      return { teamAPct: 50, teamBPct: 50 };
    }
    return { teamAPct: 100, teamBPct: 0 };
  }

  if (match.currentInnings === 1) {
    const crr = Number(match.runRate || 0);
    const overProgress = Math.min(1, match.legalBalls / (match.maxOvers * 6));
    const rateEdge = match.legalBalls > 0 ? (crr - 8.5) * 4.2 * (0.4 + 0.6 * overProgress) : 0;
    const wicketPenalty = match.wickets * 4.2;
    const rawA = 50 + rateEdge - wicketPenalty;
    const teamAPct = Math.round(Math.min(85, Math.max(15, rawA)));
    return { teamAPct, teamBPct: 100 - teamAPct };
  }

  const target = match.target || match.innings1.runs + 1;
  const runsNeeded = target - match.runs;
  const ballsLeft = Math.max(0, match.maxOvers * 6 - match.legalBalls);
  const wicketsLeft = Math.max(0, 10 - match.wickets);

  if (runsNeeded <= 0) return { teamAPct: 0, teamBPct: 100 };
  if (ballsLeft === 0 || wicketsLeft === 0) return { teamAPct: 100, teamBPct: 0 };

  const rrr = (runsNeeded * 6) / ballsLeft;
  const pressure = (rrr - 8.5) * 5.5;
  const wicketBonus = (wicketsLeft - 5) * 4.5;
  const rawB = 52 - pressure + wicketBonus;
  const teamBPct = Math.round(Math.min(95, Math.max(5, rawB)));
  return { teamAPct: 100 - teamBPct, teamBPct };
}

export function Scoreboard({ match, balls, wsStatus, summaries, showScorecard, onToggleScorecard }) {
  const latestBall = balls[balls.length - 1];
  const crease = useMemo(
    () => (match ? computeCreaseStats(balls, match.currentInnings, latestBall) : null),
    [balls, match, latestBall]
  );
  const winProb = useMemo(() => computeWinProbability(match), [match]);

  if (!match) {
    return (
      <section
        aria-label="Live Scoreboard"
        className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs animate-pulse"
      >
        <div className="h-4 w-48 rounded bg-stone-200 mb-3" />
        <div className="h-10 w-44 rounded bg-stone-200 mb-2" />
        <div className="h-4 w-64 rounded bg-stone-200" />
      </section>
    );
  }

  const battingShort = match.battingTeam === match.teamA ? match.teamAShort : match.teamBShort;

  const overBalls = balls.filter(
    (b) => b.innings === match.currentInnings && b.over === match.currentOver
  );
  const legalInOver = overBalls.filter((b) => b.isLegal).length;
  const pendingSlots = Math.max(0, 6 - legalInOver);

  const statusBadge = {
    live: {
      icon: Wifi,
      label: 'LIVE',
      cls: 'bg-rose-50 text-rose-700 border-rose-200',
    },
    reconnecting: {
      icon: RefreshCw,
      label: 'RECONNECTING',
      cls: 'bg-amber-50 text-amber-700 border-amber-200',
    },
    connecting: {
      icon: RefreshCw,
      label: 'CONNECTING',
      cls: 'bg-stone-100 text-stone-600 border-stone-200',
    },
    offline: {
      icon: WifiOff,
      label: 'OFFLINE (CACHED)',
      cls: 'bg-stone-100 text-stone-700 border-stone-300',
    },
  }[wsStatus] || { icon: Wifi, label: 'LIVE', cls: 'bg-rose-50 text-rose-700 border-rose-200' };

  const StatusIcon = statusBadge.icon;

  return (
    <section
      aria-label="Live Scoreboard"
      aria-live="polite"
      className="rounded-2xl border border-stone-200 bg-white text-stone-900 shadow-xs overflow-hidden"
    >
      {/* Top Match Header Bar */}
      <div className="px-5 sm:px-7 py-4 border-b border-stone-200 bg-stone-50/70 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <TeamCrest shortName={match.teamAShort} isBatting={match.battingTeam === match.teamA} />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-lg font-bold text-stone-900 tracking-tight truncate">
              {match.title}
            </h2>
            <p className="text-[11px] sm:text-xs text-stone-500 mt-0.5">
              Innings {match.currentInnings} of 2 · {match.maxOvers}-Over T20
            </p>
          </div>
          <TeamCrest shortName={match.teamBShort} isBatting={match.battingTeam === match.teamB} />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onToggleScorecard && (
            <button
              type="button"
              onClick={onToggleScorecard}
              aria-expanded={showScorecard}
              className={`hidden lg:inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                showScorecard
                  ? 'border-stone-900 bg-stone-900 text-white'
                  : 'border-stone-200 bg-white hover:border-stone-400 text-stone-700'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              {showScorecard ? 'Hide Scorecard' : 'Scorecard'}
            </button>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold tracking-wide ${statusBadge.cls}`}
          >
            <StatusIcon className={`h-3 w-3 ${wsStatus === 'reconnecting' ? 'animate-spin' : ''}`} />
            {statusBadge.label}
          </span>
        </div>
      </div>

      {/* Main Score & Crease Body */}
      <div className="p-5 sm:p-7 space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* Team Score */}
          <div className="lg:col-span-5 space-y-2.5">
            <div className="flex items-baseline gap-3">
              <span className="inline-flex items-center rounded-full bg-stone-900 px-3 py-0.5 text-xs font-bold text-white uppercase tracking-wider">
                {battingShort} Batting
              </span>
              <span className="text-4xl sm:text-5xl font-black tracking-tight text-stone-900 tabular-nums">
                {match.runs}/{match.wickets}
              </span>
              <span className="text-lg sm:text-xl font-semibold text-stone-500 tabular-nums">
                ({match.overs} Ov)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs sm:text-sm text-stone-600">
              <span>
                CRR <strong className="text-stone-900 tabular-nums">{match.runRate}</strong>
              </span>
              {match.currentInnings === 2 && match.innings1 && (
                <span>
                  {match.teamAShort} 1st Inn{' '}
                  <strong className="text-stone-900 tabular-nums">
                    {match.innings1.runs}/{match.innings1.wickets} ({match.innings1.overs})
                  </strong>
                </span>
              )}
              {match.currentInnings === 2 && match.target && (
                <>
                  <span>
                    Target <strong className="text-stone-900 tabular-nums">{match.target}</strong>
                  </span>
                  <span>
                    Need{' '}
                    <strong className="text-blue-700 tabular-nums">
                      {Math.max(0, match.target - match.runs)}
                    </strong>{' '}
                    off{' '}
                    <strong className="text-stone-900 tabular-nums">
                      {Math.max(0, match.maxOvers * 6 - match.legalBalls)}
                    </strong>{' '}
                    balls
                  </span>
                </>
              )}
              {match.resultText && (
                <span className="font-bold text-blue-700">{match.resultText}</span>
              )}
            </div>
          </div>

          {/* Live Striker, Non-Striker & Bowler Stats */}
          {crease && (
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8 rounded-xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-xs">
                <div className="grid grid-cols-12 text-[10px] font-bold uppercase tracking-wider text-stone-400 pb-1.5 border-b border-stone-200">
                  <span className="col-span-6">Batter</span>
                  <span className="col-span-2 text-right">R(B)</span>
                  <span className="col-span-2 text-right">4s/6s</span>
                  <span className="col-span-2 text-right">SR</span>
                </div>
                <div className="divide-y divide-stone-200/70">
                  {[
                    { ...crease.striker, isStriker: true },
                    ...(crease.nonStriker ? [{ ...crease.nonStriker, isStriker: false }] : []),
                  ].map((bat) => (
                    <div key={bat.name} className="grid grid-cols-12 items-center py-1.5">
                      <span className="col-span-6 truncate font-semibold text-stone-900">
                        {bat.name}
                        {bat.isStriker && <span className="text-blue-600 ml-1">*</span>}
                      </span>
                      <span className="col-span-2 text-right font-bold text-stone-900 tabular-nums">
                        {bat.runs}({bat.balls})
                      </span>
                      <span className="col-span-2 text-right text-stone-600 tabular-nums">
                        {bat.fours}/{bat.sixes}
                      </span>
                      <span className="col-span-2 text-right text-stone-600 tabular-nums">
                        {bat.sr}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-4 rounded-xl border border-stone-200 bg-stone-50/70 px-4 py-2.5 sm:py-3 text-xs flex sm:flex-col justify-between items-center sm:items-stretch gap-2">
                <div className="hidden sm:block text-[10px] font-bold uppercase tracking-wider text-stone-400 pb-1.5 border-b border-stone-200">
                  Bowler
                </div>
                <div className="sm:pt-2 flex sm:flex-col items-center sm:items-stretch justify-between w-full gap-2">
                  <div className="font-semibold text-stone-900 truncate">
                    <span className="sm:hidden text-stone-500 font-normal mr-1.5">Bowling:</span>
                    {crease.bowler.name}
                  </div>
                  <div className="flex items-center justify-between gap-3 text-stone-600 tabular-nums shrink-0">
                    <span className="font-bold text-stone-900">
                      {crease.bowler.overs}-{crease.bowler.runs}-{crease.bowler.wickets}
                    </span>
                    <span className="text-[11px] text-stone-500">ECON {crease.bowler.econ}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Google-style Live Win Probability Bar */}
        <div className="pt-1">
          <div className="flex items-center justify-between text-[11px] font-bold mb-1.5">
            <span className="text-blue-700">
              {match.teamAShort} {winProb.teamAPct}%
            </span>
            <span className="text-[10px] uppercase tracking-wider text-stone-400">
              Win Probability
            </span>
            <span className="text-amber-700">
              {winProb.teamBPct}% {match.teamBShort}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-stone-100 overflow-hidden flex">
            <div
              className="h-full bg-blue-600 transition-all duration-500"
              style={{ width: `${winProb.teamAPct}%` }}
            />
            <div
              className="h-full bg-amber-400 transition-all duration-500"
              style={{ width: `${winProb.teamBPct}%` }}
            />
          </div>
        </div>

        {/* Current 6-Ball Over Strip */}
        <div className="pt-4 border-t border-stone-100 flex items-center gap-3 overflow-x-auto">
          <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500 shrink-0">
            Over {match.currentOver}
          </span>
          <div className="flex items-center gap-2">
            {overBalls.map((b) => (
              <BallPill key={b.seq} ball={b} />
            ))}
            {Array.from({ length: pendingSlots }).map((_, idx) => (
              <span
                key={`pending-${idx}`}
                title="Pending delivery"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-dashed border-stone-300 text-[10px] text-stone-400"
              />
            ))}
          </div>
        </div>

        {summaries && summaries.length > 0 && (
          <div className="space-y-2">
            {summaries.map((s) => (
              <div
                key={s.innings}
                className="rounded-xl border border-stone-200 bg-stone-50 p-4 text-xs text-stone-700"
              >
                <div className="font-bold text-stone-900 mb-1">
                  Innings {s.innings} Summary
                </div>
                <p className="mb-1.5 font-medium text-stone-800">{s.summary}</p>
                <ul className="list-disc list-inside space-y-0.5 text-stone-600">
                  {s.highlights?.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

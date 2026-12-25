import React, { useState } from 'react';
import { Wifi, WifiOff, RefreshCw, Users, X } from 'lucide-react';

function BallPill({ ball }) {
  let label = String(ball.runs + ball.extras);
  let style = 'bg-slate-100 text-slate-700 border-slate-300';

  if (ball.isWicket) {
    label = 'W';
    style = 'bg-rose-600 text-white border-rose-600 font-bold';
  } else if (ball.extraType === 'wide') {
    label = `${ball.extras}wd`;
    style = 'bg-amber-50 text-amber-800 border-amber-300';
  } else if (ball.extraType === 'noball') {
    label = `${ball.runs + ball.extras}nb`;
    style = 'bg-amber-50 text-amber-800 border-amber-300';
  } else if (ball.runs === 6) {
    label = '6';
    style = 'bg-[#007a5a] text-white border-[#007a5a] font-bold';
  } else if (ball.runs === 4) {
    label = '4';
    style = 'bg-blue-600 text-white border-blue-600 font-bold';
  } else if (ball.runs === 0) {
    label = '0';
    style = 'bg-slate-100 text-slate-500 border-slate-200';
  }

  return (
    <span
      className={`inline-flex h-7 min-w-7 items-center justify-center rounded border px-1.5 text-xs font-semibold ${style}`}
      title={`Over ${ball.over}.${ball.ballInOver}: ${ball.commentary}`}
    >
      {label}
    </span>
  );
}

export function Scoreboard({ match, balls, wsStatus, summaries }) {
  const [showXI, setShowXI] = useState(false);

  if (!match) {
    return (
      <section
        aria-label="Live Scoreboard"
        className="rounded-lg border border-slate-200 bg-white p-4 animate-pulse"
      >
        <div className="h-4 w-48 rounded bg-slate-200 mb-3" />
        <div className="h-8 w-36 rounded bg-slate-200 mb-2" />
        <div className="h-4 w-64 rounded bg-slate-200" />
      </section>
    );
  }

  const recentBalls = balls.slice(-8);
  const latestBall = balls[balls.length - 1];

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
      cls: 'bg-slate-100 text-slate-600 border-slate-200',
    },
    offline: {
      icon: WifiOff,
      label: 'OFFLINE (CACHED)',
      cls: 'bg-slate-100 text-slate-700 border-slate-300',
    },
  }[wsStatus] || { icon: Wifi, label: 'LIVE', cls: 'bg-rose-50 text-rose-700 border-rose-200' };

  const StatusIcon = statusBadge.icon;

  return (
    <section
      aria-label="Live Scoreboard"
      aria-live="polite"
      className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900">{match.title}</h2>
          <p className="text-xs text-slate-500">Innings {match.currentInnings}</p>
        </div>

        <div className="flex items-center gap-2">
          {match.playingXI && (
            <button
              type="button"
              onClick={() => setShowXI((v) => !v)}
              aria-expanded={showXI}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 hover:border-[#007a5a] hover:text-[#007a5a] px-2 py-0.5 text-[11px] font-bold text-slate-700 transition cursor-pointer"
            >
              <Users className="h-3 w-3" />
              {showXI ? 'Hide XI' : 'Playing XI'}
            </button>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-bold tracking-wide ${statusBadge.cls}`}
          >
            <StatusIcon className={`h-3 w-3 ${wsStatus === 'reconnecting' ? 'animate-spin' : ''}`} />
            {statusBadge.label}
          </span>
        </div>
      </div>

      <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-sm font-bold text-slate-700 uppercase">{match.battingTeam}</span>
            <span className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 tabular-nums">
              {match.runs}/{match.wickets}
            </span>
            <span className="text-base sm:text-lg font-semibold text-slate-500 tabular-nums">
              ({match.overs} Ov)
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600">
            <span>
              CRR: <strong className="text-slate-900 tabular-nums">{match.runRate}</strong>
            </span>
            {match.currentInnings === 2 && match.target && (
              <>
                <span>
                  Target: <strong className="text-slate-900 tabular-nums">{match.target}</strong>
                </span>
                <span>
                  Need{' '}
                  <strong className="text-[#007a5a] tabular-nums">
                    {Math.max(0, match.target - match.runs)}
                  </strong>{' '}
                  off{' '}
                  <strong className="text-slate-900 tabular-nums">
                    {Math.max(0, match.maxOvers * 6 - match.legalBalls)}
                  </strong>{' '}
                  balls
                </span>
              </>
            )}
            {match.resultText && (
              <span className="font-bold text-[#007a5a]">{match.resultText}</span>
            )}
          </div>
        </div>

        {latestBall && (
          <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <div>
              Batter: <strong className="text-slate-900">{latestBall.batsman}</strong>
            </div>
            <div>
              Bowler: <strong className="text-slate-900">{latestBall.bowler}</strong>
            </div>
          </div>
        )}
      </div>

      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-2 overflow-x-auto">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 shrink-0">
          Recent:
        </span>
        {recentBalls.length === 0 ? (
          <span className="text-xs text-slate-400">Waiting for first delivery...</span>
        ) : (
          <div className="flex items-center gap-1.5">
            {recentBalls.map((b) => (
              <BallPill key={b.seq} ball={b} />
            ))}
          </div>
        )}
      </div>

      {showXI && match.playingXI && (
        <div className="mt-3 pt-3 border-t border-slate-200">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Playing XI
            </h3>
            <button
              type="button"
              onClick={() => setShowXI(false)}
              aria-label="Close Playing XI"
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[match.teamA, match.teamB].map((team) => (
              <div key={team} className="rounded border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-xs font-bold text-slate-800 mb-1.5 flex items-center justify-between">
                  <span>{team}</span>
                  {match.battingTeam === team && (
                    <span className="text-[10px] font-bold uppercase text-[#007a5a]">Batting</span>
                  )}
                </div>
                <ol className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-xs text-slate-700">
                  {(match.playingXI[team] || []).map((player, idx) => (
                    <li key={player} className="truncate">
                      <span className="text-slate-400 mr-1">{idx + 1}.</span>
                      {player}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </div>
      )}

      {summaries && summaries.length > 0 && (
        <div className="mt-3 space-y-2">
          {summaries.map((s) => (
            <div
              key={s.innings}
              className="rounded border border-emerald-200 bg-emerald-50 p-3 text-xs text-slate-800"
            >
              <div className="font-bold text-[#007a5a] mb-1">
                Innings {s.innings} Summary
              </div>
              <p className="mb-1.5 font-medium">{s.summary}</p>
              <ul className="list-disc list-inside space-y-0.5 text-slate-700">
                {s.highlights?.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

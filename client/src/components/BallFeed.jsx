import React from 'react';

export function BallFeed({ balls }) {
  const ordered = [...balls].reverse();

  return (
    <section
      aria-label="Ball by ball commentary"
      className="rounded-lg border border-slate-200 bg-white flex flex-col h-[440px] shadow-xs"
    >
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900">Ball-by-Ball Commentary</h3>
        <span className="text-xs text-slate-500">{balls.length} balls</span>
      </div>

      {ordered.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-center text-sm text-slate-500 p-4">
          Deliveries will appear here as the match progresses.
        </div>
      ) : (
        <ul
          aria-live="polite"
          className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-slate-100"
        >
          {ordered.map((ball) => {
            const total = ball.runs + ball.extras;
            let badgeCls = 'bg-slate-100 text-slate-700';
            let badgeText = `${total}`;
            if (ball.isWicket) {
              badgeCls = 'bg-rose-600 text-white';
              badgeText = 'W';
            } else if (ball.runs === 6) {
              badgeCls = 'bg-[#007a5a] text-white';
              badgeText = '6';
            } else if (ball.runs === 4) {
              badgeCls = 'bg-blue-600 text-white';
              badgeText = '4';
            } else if (ball.extraType) {
              badgeCls = 'bg-amber-100 text-amber-800';
              badgeText = ball.extraType === 'wide' ? 'WD' : 'NB';
            }

            return (
              <li key={ball.seq} className="px-4 py-3 flex items-start gap-3">
                <div className="flex flex-col items-center shrink-0 w-10">
                  <span className="text-xs font-bold font-mono text-slate-700">
                    {ball.over}.{ball.ballInOver}
                  </span>
                  <span
                    className={`mt-1 inline-flex h-6 w-6 items-center justify-center rounded text-[11px] font-bold ${badgeCls}`}
                  >
                    {badgeText}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-0.5">
                    <span className="truncate font-semibold text-slate-700">
                      {ball.bowler} to {ball.batsman}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">#{ball.seq}</span>
                  </div>
                  <p className="text-sm text-slate-800 leading-snug">{ball.commentary}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

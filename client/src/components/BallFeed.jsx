import React from 'react';
import { Radio } from 'lucide-react';

export function BallFeed({ balls }) {
  const ordered = [...balls].reverse();

  return (
    <section
      aria-label="Ball by ball commentary"
      className="rounded-2xl border border-stone-200 bg-white flex flex-col h-[520px] shadow-xs overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50/80 flex items-center justify-between">
        <h3 className="text-sm font-bold text-stone-900 flex items-center gap-2">
          <Radio className="h-4 w-4 text-amber-600" />
          Ball-by-Ball Commentary
        </h3>
        <span className="rounded-full bg-white border border-stone-200 px-2.5 py-0.5 text-[11px] font-semibold text-stone-600">
          {balls.length} balls
        </span>
      </div>

      {ordered.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-center text-sm text-stone-500 p-6">
          Deliveries will appear here as the match progresses.
        </div>
      ) : (
        <ul
          aria-live="polite"
          className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-stone-100"
        >
          {ordered.map((ball) => {
            const total = ball.runs + ball.extras;
            let badgeCls = 'bg-stone-100 text-stone-700';
            let rowAccent = 'border-l-4 border-l-transparent';
            let badgeText = `${total}`;
            if (ball.isWicket) {
              badgeCls = 'bg-rose-600 text-white';
              rowAccent = 'border-l-4 border-l-rose-500 bg-rose-50/40';
              badgeText = 'W';
            } else if (ball.runs === 6) {
              badgeCls = 'bg-amber-400 text-stone-950';
              rowAccent = 'border-l-4 border-l-amber-400 bg-amber-50/40';
              badgeText = '6';
            } else if (ball.runs === 4) {
              badgeCls = 'bg-blue-600 text-white';
              rowAccent = 'border-l-4 border-l-blue-500 bg-blue-50/30';
              badgeText = '4';
            } else if (ball.extraType) {
              badgeCls = 'bg-amber-100 text-amber-800';
              rowAccent = 'border-l-4 border-l-amber-400';
              badgeText = ball.extraType === 'wide' ? 'WD' : 'NB';
            }

            return (
              <li
                key={ball.seq}
                className={`px-5 py-3.5 flex items-start gap-3.5 hover:bg-stone-50/80 transition-colors ${rowAccent}`}
              >
                <div className="flex flex-col items-center shrink-0 w-10">
                  <span className="text-xs font-bold font-mono text-stone-600">
                    {ball.over}.{ball.ballInOver}
                  </span>
                  <span
                    className={`mt-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${badgeCls}`}
                  >
                    {badgeText}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-stone-500 mb-0.5">
                    <span className="truncate font-semibold text-stone-700">
                      {ball.bowler} to {ball.batsman}
                    </span>
                    <span className="font-mono text-[11px] text-stone-400">#{ball.seq}</span>
                  </div>
                  <p className="text-sm text-stone-800 leading-relaxed">{ball.commentary}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

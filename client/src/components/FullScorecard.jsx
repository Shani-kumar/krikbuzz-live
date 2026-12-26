import React, { useState, useEffect } from 'react';
import { apiRequest } from '../api.js';

export function FullScorecard({ match, lastSeq }) {
  const [scorecard, setScorecard] = useState(null);
  const [selectedInnings, setSelectedInnings] = useState(1);

  useEffect(() => {
    if (match?.currentInnings) {
      setSelectedInnings(match.currentInnings);
    }
  }, [match?.currentInnings]);

  useEffect(() => {
    if (!match?.id) return;
    apiRequest(`/api/matches/${match.id}/stats`)
      .then((data) => {
        if (data.scorecard) setScorecard(data.scorecard);
      })
      .catch(() => {});
  }, [match?.id, lastSeq]);

  if (!match || !scorecard) {
    return (
      <section className="rounded-2xl border border-stone-200 bg-white p-6 text-sm text-stone-500">
        Loading full scorecard...
      </section>
    );
  }

  const card = selectedInnings === 2 ? scorecard.innings2 : scorecard.innings1;

  return (
    <section
      aria-label="Full Match Scorecard"
      className="rounded-2xl border border-stone-200 bg-white shadow-sm overflow-hidden"
    >
      {/* Team Innings Switcher (Google Cricket style) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-stone-200 bg-stone-50">
        <div className="flex items-center gap-2">
          {[scorecard.innings1, scorecard.innings2].map((inn) => {
            const active = selectedInnings === inn.innings;
            return (
              <button
                key={inn.innings}
                type="button"
                onClick={() => setSelectedInnings(inn.innings)}
                className={`rounded-full px-4 py-1.5 text-xs font-bold transition cursor-pointer ${
                  active
                    ? 'bg-stone-900 text-white'
                    : 'bg-white border border-stone-200 text-stone-700 hover:border-stone-400'
                }`}
              >
                {inn.battingTeam} ({inn.total.runs}/{inn.total.wickets})
              </button>
            );
          })}
        </div>
        <span className="text-xs font-semibold text-stone-500 tabular-nums">
          Total: {card.total.runs}/{card.total.wickets} ({card.total.overs} Ov) · Extras: {card.extras}
        </span>
      </div>

      {/* Batting Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50/60 text-[11px] font-bold uppercase tracking-wider text-stone-500">
              <th className="py-2.5 px-5">Batter</th>
              <th className="py-2.5 px-3 text-right">R</th>
              <th className="py-2.5 px-3 text-right">B</th>
              <th className="py-2.5 px-3 text-right">4s</th>
              <th className="py-2.5 px-3 text-right">6s</th>
              <th className="py-2.5 px-5 text-right">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {card.batters.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-5 px-5 text-center text-stone-500">
                  No batting data yet for {card.battingTeam}.
                </td>
              </tr>
            ) : (
              card.batters.map((bat) => (
                <tr key={bat.name} className="hover:bg-stone-50/70">
                  <td className="py-2.5 px-5">
                    <div className="font-semibold text-stone-900">
                      {bat.name}
                      {!bat.out && <span className="text-amber-600 ml-1">*</span>}
                    </div>
                    <div
                      className={`text-[11px] ${
                        bat.out ? 'text-stone-500' : 'font-semibold text-emerald-700'
                      }`}
                    >
                      {bat.dismissalText}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold text-stone-900 tabular-nums">
                    {bat.runs}
                  </td>
                  <td className="py-2.5 px-3 text-right text-stone-600 tabular-nums">{bat.balls}</td>
                  <td className="py-2.5 px-3 text-right text-stone-600 tabular-nums">{bat.fours}</td>
                  <td className="py-2.5 px-3 text-right text-stone-600 tabular-nums">{bat.sixes}</td>
                  <td className="py-2.5 px-5 text-right text-stone-600 tabular-nums">{bat.sr}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {card.yetToBat.length > 0 && (
        <div className="px-5 py-3 border-t border-stone-100 bg-stone-50/40 text-xs text-stone-600">
          <span className="font-bold text-stone-700 mr-1.5">Yet to bat:</span>
          {card.yetToBat.join(', ')}
        </div>
      )}

      {/* Bowling Table */}
      <div className="border-t border-stone-200 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50/80 text-[11px] font-bold uppercase tracking-wider text-stone-500">
              <th className="py-2.5 px-5">{card.bowlingTeam} Bowling</th>
              <th className="py-2.5 px-3 text-right">O</th>
              <th className="py-2.5 px-3 text-right">R</th>
              <th className="py-2.5 px-3 text-right">W</th>
              <th className="py-2.5 px-5 text-right">ECON</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {card.bowlers.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-5 px-5 text-center text-stone-500">
                  No bowling data yet for {card.bowlingTeam}.
                </td>
              </tr>
            ) : (
              card.bowlers.map((bw) => (
                <tr key={bw.name} className="hover:bg-stone-50/70">
                  <td className="py-2.5 px-5 font-semibold text-stone-900">{bw.name}</td>
                  <td className="py-2.5 px-3 text-right text-stone-700 tabular-nums">{bw.overs}</td>
                  <td className="py-2.5 px-3 text-right text-stone-700 tabular-nums">{bw.runs}</td>
                  <td className="py-2.5 px-3 text-right font-bold text-stone-900 tabular-nums">
                    {bw.wickets}
                  </td>
                  <td className="py-2.5 px-5 text-right text-stone-600 tabular-nums">{bw.econ}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

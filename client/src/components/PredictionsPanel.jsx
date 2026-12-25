import React, { useState, useEffect, useCallback } from 'react';
import { Lock, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../api.js';

const BUCKETS = [
  { id: '0-5', label: '0-5 runs', desc: 'Tight over' },
  { id: '6-10', label: '6-10 runs', desc: 'Steady' },
  { id: '11+', label: '11+ runs', desc: 'Big over' },
];

export function PredictionsPanel({ match, user, onRequireAuth, refreshSignal }) {
  const [myPredictions, setMyPredictions] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const matchId = match?.id || 'demo';
  const nextOver = match ? Math.min(match.maxOvers, match.currentOver + 1) : 2;
  const currentInnings = match?.currentInnings || 1;

  const loadData = useCallback(async () => {
    try {
      const lbData = await apiRequest(`/api/matches/${matchId}/leaderboard`);
      setLeaderboard(lbData.leaderboard || []);
      if (user) {
        const myData = await apiRequest(`/api/matches/${matchId}/predictions/me`);
        setMyPredictions(myData.predictions || []);
      } else {
        setMyPredictions([]);
      }
    } catch {
      // Ignore transient errors
    }
  }, [matchId, user]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshSignal]);

  const existingForNextOver = myPredictions.find(
    (p) => p.innings === currentInnings && p.over === nextOver
  );

  const handlePredict = async (bucket) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/matches/${matchId}/predictions`, {
        method: 'POST',
        body: JSON.stringify({
          innings: currentInnings,
          over: nextOver,
          bucket,
        }),
      });
      setFeedback({ type: 'ok', text: `Locked "${bucket}" for Innings ${currentInnings}, Over ${nextOver}.` });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white flex flex-col h-[400px] shadow-xs overflow-hidden">
      <section
        aria-label="Over Predictions"
        className="p-4 border-b border-slate-200 shrink-0"
      >
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-sm font-bold text-slate-900">
            Predict Over {nextOver} (Inn {currentInnings})
          </h3>
          <span className="text-[11px] text-slate-500">10 pts exact / 3 pts next</span>
        </div>

        {existingForNextOver ? (
          <div className="rounded border border-emerald-200 bg-emerald-50 p-3 flex items-center gap-2 text-sm text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-[#007a5a] shrink-0" />
            <span>
              Locked <strong>{existingForNextOver.bucket}</strong> for Over {nextOver}.
            </span>
          </div>
        ) : match?.status === 'completed' ? (
          <div className="rounded border border-slate-200 bg-slate-50 p-3 flex items-center gap-2 text-xs text-slate-500">
            <Lock className="h-4 w-4" /> Match completed.
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((b) => (
              <button
                key={b.id}
                type="button"
                disabled={submitting}
                onClick={() => handlePredict(b.id)}
                className="rounded border border-slate-200 bg-slate-50 hover:border-[#007a5a] hover:bg-emerald-50 p-2.5 text-center transition disabled:opacity-50 cursor-pointer"
              >
                <div className="text-sm font-bold text-slate-900">{b.label}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{b.desc}</div>
              </button>
            ))}
          </div>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-2 text-xs font-medium ${feedback.type === 'ok' ? 'text-[#007a5a]' : 'text-rose-600'}`}
          >
            {feedback.text}
          </p>
        )}

        {myPredictions.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-100">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Your picks
            </p>
            <div className="flex flex-wrap gap-1.5">
              {myPredictions.slice(0, 6).map((p) => (
                <span
                  key={p.id}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                    p.scored
                      ? p.points_awarded > 0
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
                      : 'border-blue-200 bg-blue-50 text-blue-800'
                  }`}
                >
                  Inn{p.innings} Ov{p.over}: <strong>{p.bucket}</strong>
                  {p.scored ? ` (+${p.points_awarded})` : ' (pending)'}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      <section
        aria-label="Prediction Leaderboard"
        className="p-4 flex-1 overflow-y-auto custom-scrollbar"
      >
        <h3 className="text-sm font-bold text-slate-900 mb-2.5">Leaderboard</h3>

        {leaderboard.length === 0 ? (
          <p className="text-xs text-slate-500">
            No scored predictions yet. Pick an over bucket above to join.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {leaderboard.slice(0, 10).map((entry) => (
              <li
                key={entry.userId}
                className="flex items-center justify-between py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-5 font-bold text-slate-500">#{entry.rank}</span>
                  <span className="truncate font-semibold text-slate-800">{entry.name}</span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-slate-500">{entry.exactHits} exact</span>
                  <span className="font-bold text-[#007a5a] tabular-nums">{entry.points} pts</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

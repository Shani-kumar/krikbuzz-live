import React, { useState, useEffect, useCallback } from 'react';
import { Lock, CheckCircle2, Trophy, Target } from 'lucide-react';
import { apiRequest } from '../api.js';

const BUCKETS = [
  { id: '0-5', label: '0-5 runs', desc: 'Tight over' },
  { id: '6-10', label: '6-10 runs', desc: 'Steady' },
  { id: '11+', label: '11+ runs', desc: 'Big over' },
];

export function PredictionsPanel({ match, user, onRequireAuth, refreshSignal, embedded = false }) {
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
    <div
      className={
        embedded
          ? 'flex flex-col flex-1 min-h-0'
          : 'rounded-2xl border border-stone-200 bg-white flex flex-col h-[460px] shadow-xs overflow-hidden'
      }
    >
      <section
        aria-label="Over Predictions"
        className="p-5 border-b border-stone-200 bg-stone-50/70 shrink-0"
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-stone-900 flex items-center gap-2">
            <Target className="h-4 w-4 text-amber-600" />
            Predict Over {nextOver} (Inn {currentInnings})
          </h3>
          <span className="rounded-full bg-white border border-stone-200 px-2.5 py-0.5 text-[11px] font-medium text-stone-600">
            10 pts exact · 3 pts next
          </span>
        </div>

        {existingForNextOver ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 flex items-center gap-2.5 text-sm text-stone-900">
            <CheckCircle2 className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              Locked <strong>{existingForNextOver.bucket}</strong> for Over {nextOver}.
            </span>
          </div>
        ) : match?.status === 'completed' ? (
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 flex items-center gap-2 text-xs text-stone-500">
            <Lock className="h-4 w-4" /> Match completed.
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2.5">
            {BUCKETS.map((b) => (
              <button
                key={b.id}
                type="button"
                disabled={submitting}
                onClick={() => handlePredict(b.id)}
                className="rounded-xl border border-stone-200 bg-white hover:border-stone-900 hover:bg-stone-50 p-3 text-center transition disabled:opacity-50 cursor-pointer"
              >
                <div className="text-sm font-bold text-stone-900">{b.label}</div>
                <div className="text-[11px] text-stone-500 mt-0.5">{b.desc}</div>
              </button>
            ))}
          </div>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-2.5 text-xs font-medium ${feedback.type === 'ok' ? 'text-stone-800' : 'text-rose-600'}`}
          >
            {feedback.text}
          </p>
        )}

        {myPredictions.length > 0 && (
          <div className="mt-3 pt-3 border-t border-stone-200/70">
            <p className="text-[11px] font-bold uppercase tracking-wider text-stone-400 mb-1.5">
              Your picks
            </p>
            <div className="flex flex-wrap gap-1.5">
              {myPredictions.slice(0, 6).map((p) => (
                <span
                  key={p.id}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] ${
                    p.scored
                      ? p.points_awarded > 0
                        ? 'border-amber-300 bg-amber-50 text-stone-900'
                        : 'border-stone-200 bg-stone-50 text-stone-500'
                      : 'border-stone-300 bg-white text-stone-700'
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
        className="p-5 flex-1 overflow-y-auto custom-scrollbar"
      >
        <h3 className="text-sm font-bold text-stone-900 mb-3 flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-500" />
          Leaderboard
        </h3>

        {leaderboard.length === 0 ? (
          <p className="text-xs text-stone-500">
            No scored predictions yet. Pick an over bucket above to join.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {leaderboard.slice(0, 10).map((entry) => {
              const rankBadge =
                entry.rank === 1
                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                  : entry.rank === 2
                    ? 'bg-stone-200 text-stone-700 border-stone-300'
                    : entry.rank === 3
                      ? 'bg-orange-100 text-orange-800 border-orange-300'
                      : 'bg-stone-50 text-stone-500 border-stone-200';
              return (
                <li
                  key={entry.userId}
                  className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50/70 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold shrink-0 ${rankBadge}`}
                    >
                      {entry.rank}
                    </span>
                    <span className="truncate font-semibold text-stone-800">{entry.name}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-stone-500">{entry.exactHits} exact</span>
                    <span className="font-bold text-stone-900 tabular-nums">{entry.points} pts</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

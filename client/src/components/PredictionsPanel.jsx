import React, { useState } from 'react';
import { Target, Trophy, Lock, CheckCircle2, AlertCircle } from 'lucide-react';
import { api } from '../api.js';

const BUCKETS = [
  { id: '0-5', label: '0–5 runs', hint: 'Tight over' },
  { id: '6-10', label: '6–10 runs', hint: 'Par over' },
  { id: '11+', label: '11+ runs', hint: 'Big over' },
];

export default function PredictionsPanel({
  matchId,
  scorecard,
  user,
  token,
  myPredictions,
  leaderboard,
  onPredictionCreated,
  onOpenAuth,
}) {
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const openOver = scorecard?.openPredictionOver;
  const currentInnings = scorecard?.currentInnings || 1;
  const currentCycle = scorecard?.cycle || 1;

  const existingForOpenOver = myPredictions.find(
    (p) => p.cycle === currentCycle && p.innings === currentInnings && p.over === openOver,
  );

  const handleSubmit = async () => {
    if (!token || !user) {
      onOpenAuth?.();
      return;
    }
    if (!openOver) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const data = await api.submitPrediction(
        matchId,
        { innings: currentInnings, over: openOver, bucket: selectedBucket },
        token,
      );
      setFeedback({ type: 'ok', text: `Locked in ${selectedBucket} for Innings ${currentInnings}, Over ${openOver}!` });
      onPredictionCreated?.(data.prediction);
    } catch (err) {
      setFeedback({ type: 'err', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Prediction card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-white">Predict Next Over</h3>
          </div>
          {openOver ? (
            <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 tabular-nums">
              Inn {currentInnings} · Over {openOver} OPEN
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] text-slate-400">
              <Lock className="h-3 w-3" /> Closed
            </span>
          )}
        </div>

        <p className="text-xs text-slate-400 mb-3">
          Exact bucket earns <strong className="text-emerald-300">10 pts</strong>, adjacent earns{' '}
          <strong className="text-amber-300">3 pts</strong>. Predictions lock the instant Over {openOver ?? '—'} begins.
        </p>

        {existingForOpenOver ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-center gap-2.5 text-sm text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              You predicted <strong>{existingForOpenOver.bucket}</strong> runs for Over {openOver}. Scoring happens when the over ends!
            </span>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 mb-3">
              {BUCKETS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedBucket(b.id)}
                  className={`rounded-xl border p-2.5 text-center transition-all ${
                    selectedBucket === b.id
                      ? 'border-emerald-400 bg-emerald-500/20 text-white shadow-sm shadow-emerald-500/20'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="text-sm font-bold tabular-nums">{b.label}</div>
                  <div className="text-[11px] text-slate-400">{b.hint}</div>
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={submitting || !openOver}
              onClick={handleSubmit}
              className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-sm py-2.5 transition-colors"
            >
              {!user
                ? 'Sign in to lock prediction'
                : submitting
                  ? 'Locking prediction…'
                  : openOver
                    ? `Lock "${selectedBucket}" for Over ${openOver}`
                    : 'No open over right now'}
            </button>
          </>
        )}

        {feedback && (
          <div
            role="status"
            className={`mt-3 rounded-xl px-3 py-2 text-xs flex items-center gap-2 ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-red-500/15 text-red-300 border border-red-500/30'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* My Predictions */}
      {myPredictions.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
            Your predictions
          </h4>
          <div className="space-y-2">
            {myPredictions.slice(0, 6).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl bg-slate-950/60 border border-slate-800/70 px-3 py-2 text-xs tabular-nums"
              >
                <span className="text-slate-300">
                  Inn {p.innings} · Over {p.over} — <strong className="text-white">{p.bucket}</strong>
                </span>
                {p.scored ? (
                  <span
                    className={`font-bold ${
                      p.points === 10
                        ? 'text-emerald-400'
                        : p.points === 3
                          ? 'text-amber-300'
                          : 'text-slate-500'
                    }`}
                  >
                    Actual {p.actualRuns} ({p.actualBucket}) · +{p.points} pts
                  </span>
                ) : (
                  <span className="text-sky-300 font-medium">Pending</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Leaderboard */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Trophy className="h-3.5 w-3.5 text-amber-400" />
            <span>Live Leaderboard</span>
          </div>
          <span className="text-[11px] text-slate-500">{leaderboard.length} fans</span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No predictions yet — lock the first over to claim #1!
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60">
            {leaderboard.slice(0, 10).map((entry) => (
              <div
                key={entry.userId}
                className={`flex items-center justify-between px-4 py-2.5 text-sm ${
                  user?.id === entry.userId ? 'bg-emerald-500/10' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold tabular-nums shrink-0 ${
                      entry.rank === 1
                        ? 'bg-amber-400 text-slate-950'
                        : entry.rank === 2
                          ? 'bg-slate-300 text-slate-950'
                          : entry.rank === 3
                            ? 'bg-amber-700 text-white'
                            : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="font-medium text-slate-100 truncate">
                      {entry.name}
                      {user?.id === entry.userId && (
                        <span className="ml-1.5 text-[10px] font-semibold text-emerald-400">(you)</span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {entry.exactHits} exact · {entry.adjacentHits} close · {entry.totalPredictions} picks
                    </div>
                  </div>
                </div>
                <span className="font-extrabold text-emerald-300 tabular-nums shrink-0">
                  {entry.points} pts
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { Sparkles, Radio } from 'lucide-react';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'boundaries', label: '4s & 6s' },
  { id: 'wickets', label: 'Wickets' },
  { id: 'extras', label: 'Extras' },
];

function badgeStyle(ball) {
  if (ball.isWicket) return 'bg-red-500 text-white shadow-sm shadow-red-500/40';
  if (ball.batterRuns === 6 && !ball.extraType) return 'bg-amber-400 text-slate-950 font-extrabold shadow-sm shadow-amber-400/40';
  if (ball.batterRuns === 4 && !ball.extraType) return 'bg-emerald-500 text-slate-950 font-extrabold shadow-sm shadow-emerald-500/40';
  if (ball.extraType) return 'bg-sky-500/20 text-sky-300 border border-sky-400/40';
  if (ball.totalRuns === 0) return 'bg-slate-800 text-slate-400 border border-slate-700';
  return 'bg-slate-700/80 text-white';
}

export default function BallFeed({ balls, replayedCount }) {
  const [filter, setFilter] = useState('all');

  const filteredBalls = useMemo(() => {
    if (filter === 'boundaries') return balls.filter((b) => (b.batterRuns === 4 || b.batterRuns === 6) && !b.extraType);
    if (filter === 'wickets') return balls.filter((b) => b.isWicket);
    if (filter === 'extras') return balls.filter((b) => Boolean(b.extraType));
    return balls;
  }, [balls, filter]);

  if (!balls.length) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center">
        <Radio className="mx-auto h-7 w-7 text-slate-600 mb-2" />
        <p className="text-sm font-medium text-slate-300">Waiting for the next delivery…</p>
        <p className="text-xs text-slate-500 mt-1">
          Balls appear here in real time with AI commentary.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5" aria-label="Ball-by-ball commentary feed" aria-live="polite">
      {/* Key-moment filters */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {FILTERS.map((f) => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                active
                  ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {replayedCount > 0 && (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300 flex items-center justify-between">
          <span>Reconnected cleanly — caught up on {replayedCount} missed ball{replayedCount === 1 ? '' : 's'} in sequence.</span>
        </div>
      )}

      {filteredBalls.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 text-center text-xs text-slate-400">
          No deliveries match this filter yet.
        </div>
      ) : null}

      {filteredBalls.map((ball, idx) => {
        const isLatest = idx === 0;
        const flashClass = isLatest
          ? ball.isWicket
            ? 'animate-flash-wicket'
            : ball.batterRuns >= 4 && !ball.extraType
              ? 'animate-flash-boundary'
              : ''
          : '';
        const isOverEnd = ball.isLegal && ball.legalBallCount > 0 && ball.legalBallCount % 6 === 0;

        return (
          <article
            key={ball.seq}
            className={`rounded-2xl border p-3.5 transition-colors animate-ball-in ${flashClass} ${
              ball.isWicket
                ? 'border-red-500/40 bg-red-950/20'
                : ball.batterRuns === 6 && !ball.extraType
                  ? 'border-amber-500/35 bg-amber-950/15'
                  : ball.batterRuns === 4 && !ball.extraType
                    ? 'border-emerald-500/30 bg-emerald-950/15'
                    : 'border-slate-800/80 bg-slate-900/60'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center shrink-0 w-12">
                <span className="text-xs font-bold text-slate-300 tabular-nums">{ball.overBall}</span>
                <span
                  className={`mt-1.5 inline-flex h-8 min-w-[32px] px-2 items-center justify-center rounded-full text-xs font-bold tabular-nums ${badgeStyle(ball)}`}
                >
                  {ball.label}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <div className="text-xs font-semibold text-slate-200">
                    {ball.bowler} <span className="text-slate-500 font-normal">to</span> {ball.striker}
                    {ball.isWicket && (
                      <span className="ml-2 inline-flex rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-300">
                        {ball.wicketKind || 'OUT'}
                      </span>
                    )}
                    {isOverEnd && (
                      <span className="ml-2 inline-flex rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                        End of over {ball.over}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-500 tabular-nums">seq #{ball.seq}</span>
                </div>

                {ball.commentary ? (
                  <p className="text-sm text-slate-300 leading-relaxed">{ball.commentary}</p>
                ) : (
                  <p className="text-xs text-slate-500 inline-flex items-center gap-1.5 italic">
                    <Sparkles className="h-3 w-3 animate-pulse text-emerald-400" />
                    Generating AI commentary…
                  </p>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

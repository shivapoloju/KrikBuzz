import React from 'react';
import { BarChart2 } from 'lucide-react';
import { api } from '../api.js';

const REACTION_EMOJIS = ['🔥', '6️⃣', '💀', '👏', '😱', '🏏'];

export default function ReactionsBar({
  matchId,
  token,
  user,
  floatingReactions,
  poll,
  onPollUpdate,
  onOpenAuth,
}) {
  const sendReaction = async (emoji) => {
    try {
      await api.sendReaction(matchId, emoji, token);
    } catch {
      // rate limit silently ignored for snappy taps
    }
  };

  const vote = async (optionId) => {
    if (!token || !user) {
      onOpenAuth?.();
      return;
    }
    try {
      const res = await api.votePoll(matchId, optionId, token);
      onPollUpdate?.(res.poll);
    } catch {
      // already voted
    }
  };

  return (
    <div className="space-y-3">
      {/* Live Reaction Strip */}
      <div className="relative rounded-2xl border border-slate-800 bg-slate-900/70 px-3 py-2.5 flex items-center justify-between gap-2 overflow-visible">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 shrink-0 hidden sm:inline">
          Crowd Pulse
        </span>
        <div className="flex items-center justify-between sm:justify-end gap-1.5 w-full sm:w-auto">
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => sendReaction(emoji)}
              aria-label={`React with ${emoji}`}
              className="flex h-9 w-10 items-center justify-center rounded-xl border border-slate-800 bg-slate-950/70 hover:bg-slate-800 hover:border-emerald-500/40 active:scale-90 text-base transition-all"
            >
              {emoji}
            </button>
          ))}
        </div>

        {/* Floating burst emojis */}
        <div className="pointer-events-none fixed bottom-24 right-4 sm:right-10 z-40 flex flex-col-reverse items-end gap-1">
          {floatingReactions.map((r) => (
            <span
              key={r.id}
              className="animate-float-up inline-flex items-center gap-1 rounded-full bg-slate-900/85 border border-slate-700/80 px-2.5 py-1 text-sm shadow-lg"
            >
              <span>{r.emoji}</span>
              <span className="text-[10px] font-medium text-slate-300 max-w-[70px] truncate">
                {r.userName}
              </span>
            </span>
          ))}
        </div>
      </div>

      {/* Live Fan Poll */}
      {poll && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <BarChart2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>{poll.question}</span>
            </div>
            <span className="text-[10px] text-slate-500 tabular-nums">
              {poll.totalVotes} vote{poll.totalVotes === 1 ? '' : 's'}
            </span>
          </div>

          <div className="space-y-1.5">
            {poll.options.map((opt) => {
              const selected = poll.myVote === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={Boolean(poll.myVote)}
                  onClick={() => vote(opt.id)}
                  className={`relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                    selected
                      ? 'border-emerald-400/60 text-white'
                      : poll.myVote
                        ? 'border-slate-800 text-slate-300 cursor-default'
                        : 'border-slate-800 bg-slate-950/60 hover:border-emerald-500/40 text-slate-200'
                  }`}
                >
                  {poll.myVote && (
                    <div
                      style={{ width: `${opt.pct}%` }}
                      className={`absolute inset-y-0 left-0 transition-all duration-500 ${
                        selected ? 'bg-emerald-500/25' : 'bg-slate-800/70'
                      }`}
                    />
                  )}
                  <div className="relative flex items-center justify-between gap-2">
                    <span>
                      {opt.label}
                      {selected && <span className="ml-1.5 text-emerald-400 font-bold">✓</span>}
                    </span>
                    {poll.myVote && <span className="tabular-nums font-bold">{opt.pct}%</span>}
                  </div>
                </button>
              );
            })}
          </div>
          {!user && !poll.myVote && (
            <p className="mt-2 text-[10px] text-slate-500">Tap an option to sign in and vote.</p>
          )}
        </div>
      )}
    </div>
  );
}

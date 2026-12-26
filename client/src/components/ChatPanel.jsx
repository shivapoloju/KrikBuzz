import React, { useEffect, useRef, useState } from 'react';
import { Send, ShieldAlert, MessageSquare, ShieldCheck } from 'lucide-react';
import { api } from '../api.js';

export default function ChatPanel({ matchId, messages, user, token, onOpenAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!token || !user) {
      onOpenAuth?.();
      return;
    }
    const clean = text.trim();
    if (!clean) return;

    setSending(true);
    setError(null);
    try {
      await api.sendChat(matchId, clean, token);
      setText('');
    } catch (err) {
      if (err.status === 422) {
        setError({ kind: 'mod', text: `Blocked by moderation: ${err.message}` });
      } else if (err.status === 429) {
        setError({ kind: 'rate', text: err.message });
      } else {
        setError({ kind: 'err', text: err.message });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/70 overflow-hidden h-[460px] lg:h-[520px]">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
          <span>Fan Chat</span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
          <ShieldCheck className="h-3 w-3 text-emerald-400" /> AI moderated
        </span>
      </div>

      <div
        ref={listRef}
        className="flex-1 overflow-y-auto p-3 space-y-2.5"
        aria-live="polite"
        aria-label="Fan chat messages"
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 text-xs px-4">
            <MessageSquare className="h-6 w-6 mb-2 text-slate-700" />
            <p>Quiet in the stands! Start the banter.</p>
          </div>
        ) : (
          messages.map((m) => {
            const isMine = user?.id === m.userId;
            return (
              <div
                key={m.id}
                className={`rounded-xl px-3 py-2 text-sm ${
                  isMine
                    ? 'bg-emerald-500/15 border border-emerald-500/25 ml-6'
                    : 'bg-slate-950/70 border border-slate-800/70 mr-6'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                    {m.userName}
                    {m.userRole === 'admin' && (
                      <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold uppercase text-amber-300">
                        Admin
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] text-slate-500 tabular-nums">
                    {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="text-slate-300 break-words text-[13px] leading-snug">{m.text}</p>
              </div>
            );
          })
        )}
      </div>

      {error && (
        <div
          role="alert"
          className={`mx-3 mb-2 rounded-xl px-3 py-2 text-xs flex items-start gap-2 border ${
            error.kind === 'mod'
              ? 'bg-red-500/15 border-red-500/35 text-red-200'
              : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{error.text}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="p-3 border-t border-slate-800 flex gap-2 bg-slate-950/40">
        <input
          type="text"
          value={text}
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Cheer your team… (5 msgs / 10s)' : 'Sign in to join fan chat…'}
          aria-label="Chat message"
          className="flex-1 min-w-0 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-400"
        />
        <button
          type="submit"
          disabled={sending || (user && !text.trim())}
          aria-label="Send chat message"
          className="inline-flex items-center justify-center rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 px-3.5 py-2 text-slate-950 font-semibold transition-colors"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}

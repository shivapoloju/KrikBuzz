import React, { useState } from 'react';
import { SlidersHorizontal, Play, Pause, RotateCcw, Zap } from 'lucide-react';
import { api } from '../api.js';

const EVENTS = [
  { id: 'random', label: 'Ball', cls: 'bg-slate-800 text-white hover:bg-slate-700' },
  { id: '4', label: '4', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30' },
  { id: '6', label: '6', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30' },
  { id: 'W', label: 'W', cls: 'bg-red-500/20 text-red-300 border-red-500/40 hover:bg-red-500/30' },
  { id: 'WD', label: 'WD', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40 hover:bg-sky-500/30' },
];

export default function AdminPanel({ matchId, token, simPaused, onRefreshMatch }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const run = async (payload, label) => {
    setBusy(true);
    setMsg('');
    try {
      await api.simulate(matchId, payload, token);
      setMsg(label);
      onRefreshMatch?.();
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-950/15 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Admin Simulator Controls</span>
        </div>
        {msg && <span className="text-[11px] text-amber-200">{msg}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {EVENTS.map((ev) => (
          <button
            key={ev.id}
            type="button"
            disabled={busy}
            onClick={() => run({ action: 'step', event: ev.id }, `Simulated ${ev.label}`)}
            className={`inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 ${ev.cls}`}
          >
            <Zap className="h-3 w-3" /> {ev.label}
          </button>
        ))}

        <button
          type="button"
          disabled={busy}
          onClick={() => run({ action: 'step', count: 6, event: 'random' }, 'Simulated 1 over')}
          className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-200 disabled:opacity-50"
        >
          +6 Balls
        </button>

        {simPaused ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => run({ action: 'start' }, 'Auto-sim resumed')}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/20 hover:bg-emerald-500/30 px-2.5 py-1.5 text-xs font-semibold text-emerald-300"
          >
            <Play className="h-3 w-3" /> Start Auto
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => run({ action: 'stop' }, 'Auto-sim paused')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-300"
          >
            <Pause className="h-3 w-3" /> Pause Auto
          </button>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => run({ action: 'reset' }, 'Started new cycle')}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-400"
        >
          <RotateCcw className="h-3 w-3" /> New Cycle
        </button>
      </div>
    </div>
  );
}

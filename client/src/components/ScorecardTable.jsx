import React, { useState } from 'react';

export default function ScorecardTable({ scorecard }) {
  const [selectedInnings, setSelectedInnings] = useState(scorecard?.currentInnings || 1);

  if (!scorecard) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-sm text-slate-400">
        Scorecard is loading…
      </div>
    );
  }

  const inn = scorecard.innings?.[selectedInnings] || scorecard.innings?.[1];
  const hasInn2 = scorecard.innings?.[2]?.legalBalls > 0 || scorecard.currentInnings === 2;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        {[1, 2].map((num) => {
          const data = scorecard.innings?.[num];
          const disabled = num === 2 && !hasInn2;
          return (
            <button
              key={num}
              type="button"
              disabled={disabled}
              onClick={() => setSelectedInnings(num)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors border tabular-nums ${
                selectedInnings === num
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : disabled
                    ? 'bg-slate-900/30 text-slate-600 border-slate-800/50 cursor-not-allowed'
                    : 'bg-slate-900/60 text-slate-300 border-slate-800 hover:border-slate-700'
              }`}
            >
              {data?.battingTeam} {data?.runs}/{data?.wickets} ({data?.overs})
            </button>
          );
        })}
      </div>

      {/* Batting */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 text-xs font-semibold uppercase tracking-wider text-slate-400">
          <span>Batting · {inn?.battingTeam}</span>
          <span className="tabular-nums text-slate-300">
            {inn?.runs}/{inn?.wickets} ({inn?.overs})
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-800/70">
              <tr>
                <th className="py-2 px-4 font-medium">Batter</th>
                <th className="py-2 px-2 text-right font-medium">R</th>
                <th className="py-2 px-2 text-right font-medium">B</th>
                <th className="py-2 px-2 text-right font-medium">4s</th>
                <th className="py-2 px-2 text-right font-medium">6s</th>
                <th className="py-2 px-4 text-right font-medium">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 tabular-nums">
              {inn?.batters?.length ? (
                inn.batters.map((b) => (
                  <tr key={b.name} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-100">
                        {b.name}
                        {!b.out && b.name === scorecard.striker && selectedInnings === scorecard.currentInnings && (
                          <span className="text-emerald-400 ml-1">*</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">{b.dismissal}</div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-bold text-white">{b.runs}</td>
                    <td className="py-2.5 px-2 text-right text-slate-400">{b.balls}</td>
                    <td className="py-2.5 px-2 text-right text-slate-400">{b.fours}</td>
                    <td className="py-2.5 px-2 text-right text-slate-400">{b.sixes}</td>
                    <td className="py-2.5 px-4 text-right text-slate-300">{b.strikeRate}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500 text-xs">
                    No batting records yet in this innings.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t border-slate-800/80 text-xs text-slate-400 flex flex-wrap justify-between gap-2 tabular-nums">
          <span>
            Extras: <strong className="text-slate-200">{inn?.extras?.total ?? 0}</strong> (wd{' '}
            {inn?.extras?.wides ?? 0}, nb {inn?.extras?.noBalls ?? 0}, b {inn?.extras?.byes ?? 0}, lb{' '}
            {inn?.extras?.legByes ?? 0})
          </span>
          <span>
            Powerplay: <strong className="text-slate-200">{inn?.powerplayRuns ?? 0}/{inn?.powerplayWickets ?? 0}</strong>
          </span>
        </div>
      </div>

      {/* Bowling */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
        <div className="px-4 py-2.5 border-b border-slate-800 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Bowling · {inn?.bowlingTeam}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-800/70">
              <tr>
                <th className="py-2 px-4 font-medium">Bowler</th>
                <th className="py-2 px-2 text-right font-medium">O</th>
                <th className="py-2 px-2 text-right font-medium">R</th>
                <th className="py-2 px-2 text-right font-medium">W</th>
                <th className="py-2 px-4 text-right font-medium">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 tabular-nums">
              {inn?.bowlers?.length ? (
                inn.bowlers.map((bw) => (
                  <tr key={bw.name} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-medium text-slate-100">{bw.name}</td>
                    <td className="py-2.5 px-2 text-right text-slate-300">{bw.overs}</td>
                    <td className="py-2.5 px-2 text-right text-slate-300">{bw.runs}</td>
                    <td className="py-2.5 px-2 text-right font-bold text-emerald-300">{bw.wickets}</td>
                    <td className="py-2.5 px-4 text-right text-slate-300">{bw.economy}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500 text-xs">
                    No bowling records yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fall of wickets */}
      {inn?.fallOfWickets?.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Fall of wickets
          </div>
          <div className="flex flex-wrap gap-2 text-xs tabular-nums">
            {inn.fallOfWickets.map((f) => (
              <span
                key={f.seq}
                className="rounded-lg bg-red-500/10 border border-red-500/25 px-2.5 py-1 text-red-200"
              >
                {f.wicket}-{f.score} <span className="text-slate-300">{f.player}</span> ({f.overs})
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

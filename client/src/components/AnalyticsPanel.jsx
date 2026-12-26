import React, { useMemo, useState } from 'react';
import { BarChart3, TrendingUp, PieChart } from 'lucide-react';

function buildWormPoints(overSummaries) {
  let cumulative = 0;
  const pts = [{ over: 0, total: 0, wickets: 0, runs: 0 }];
  for (const ov of overSummaries || []) {
    cumulative += ov.runs;
    pts.push({ over: ov.over, total: cumulative, wickets: ov.wickets, runs: ov.runs });
  }
  return pts;
}

export default function AnalyticsPanel({ scorecard, match }) {
  const [hoveredOver, setHoveredOver] = useState(null);
  const [selectedInnings, setSelectedInnings] = useState(scorecard?.currentInnings || 1);

  const inn1 = scorecard?.innings?.[1];
  const inn2 = scorecard?.innings?.[2];
  const activeInn = selectedInnings === 2 && inn2?.overSummaries?.length ? inn2 : inn1;
  const overs = activeInn?.overSummaries || [];

  const maxOverRuns = useMemo(() => Math.max(12, ...overs.map((o) => o.runs)), [overs]);

  const worm1 = useMemo(() => buildWormPoints(inn1?.overSummaries), [inn1]);
  const worm2 = useMemo(() => buildWormPoints(inn2?.overSummaries), [inn2]);
  const hasInn2 = (inn2?.overSummaries?.length || 0) > 0;

  const maxWormOver = Math.max(6, scorecard?.maxOvers || 20, ...worm1.map((p) => p.over), ...worm2.map((p) => p.over));
  const maxWormRuns = Math.max(
    40,
    ...worm1.map((p) => p.total),
    ...worm2.map((p) => p.total),
  );

  // Scoring breakdown for active innings
  const breakdown = useMemo(() => {
    const balls = activeInn?.overSummaries?.flatMap((o) => o.balls) || [];
    let dots = 0;
    let ones = 0;
    let twosThrees = 0;
    let fours = 0;
    let sixes = 0;
    let extras = 0;
    for (const lbl of balls) {
      if (lbl === '0') dots += 1;
      else if (lbl === '1') ones += 1;
      else if (lbl === '2' || lbl === '3') twosThrees += 1;
      else if (lbl === '4') fours += 1;
      else if (lbl === '6') sixes += 1;
      else if (lbl.includes('WD') || lbl.includes('NB') || lbl.includes('wd')) extras += 1;
    }
    const total = Math.max(1, dots + ones + twosThrees + fours + sixes + extras);
    return [
      { label: 'Dots', count: dots, pct: Math.round((dots * 100) / total), color: 'bg-slate-600' },
      { label: '1s', count: ones, pct: Math.round((ones * 100) / total), color: 'bg-sky-500' },
      { label: '2s/3s', count: twosThrees, pct: Math.round((twosThrees * 100) / total), color: 'bg-indigo-400' },
      { label: '4s', count: fours, pct: Math.round((fours * 100) / total), color: 'bg-emerald-500' },
      { label: '6s', count: sixes, pct: Math.round((sixes * 100) / total), color: 'bg-amber-400' },
      { label: 'Extras', count: extras, pct: Math.round((extras * 100) / total), color: 'bg-rose-400' },
    ];
  }, [activeInn]);

  if (!scorecard || !overs.length) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
        Analytics appear once the first over gets underway.
      </div>
    );
  }

  // Worm chart geometry
  const W = 520;
  const H = 190;
  const padL = 36;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xFor = (ov) => padL + (ov / maxWormOver) * plotW;
  const yFor = (runs) => padT + plotH - (runs / maxWormRuns) * plotH;
  const toPolyline = (pts) => pts.map((p) => `${xFor(p.over).toFixed(1)},${yFor(p.total).toFixed(1)}`).join(' ');

  return (
    <div className="space-y-4">
      {/* Manhattan Chart */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-white">Manhattan — Runs per Over</h3>
          </div>
          {hasInn2 && (
            <div className="flex items-center gap-1 rounded-lg bg-slate-950 p-0.5 text-[11px]">
              {[1, 2].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setSelectedInnings(num)}
                  className={`rounded-md px-2 py-1 font-semibold transition-colors ${
                    selectedInnings === num ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Inn {num}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="h-40 flex items-end gap-1.5 sm:gap-2 overflow-x-auto pb-1 pt-6 border-b border-slate-800">
          {overs.map((ov) => {
            const heightPct = Math.max(8, Math.round((ov.runs / maxOverRuns) * 100));
            const barColor =
              ov.runs >= 11
                ? 'bg-gradient-to-t from-amber-600 to-amber-400'
                : ov.runs >= 6
                  ? 'bg-gradient-to-t from-emerald-700 to-emerald-400'
                  : 'bg-gradient-to-t from-slate-700 to-slate-500';
            const isHovered = hoveredOver?.over === ov.over;

            return (
              <button
                key={ov.over}
                type="button"
                onMouseEnter={() => setHoveredOver(ov)}
                onMouseLeave={() => setHoveredOver(null)}
                onFocus={() => setHoveredOver(ov)}
                onClick={() => setHoveredOver(ov)}
                className="group relative flex flex-col items-center justify-end h-full min-w-[26px] flex-1 focus:outline-none"
                aria-label={`Over ${ov.over}: ${ov.runs} runs, ${ov.wickets} wickets`}
              >
                {/* Wicket dot(s) */}
                {ov.wickets > 0 && (
                  <div className="flex gap-0.5 mb-1">
                    {Array.from({ length: Math.min(3, ov.wickets) }).map((_, i) => (
                      <span
                        key={i}
                        className="h-2 w-2 rounded-full bg-red-500 ring-2 ring-red-500/30"
                        title={`${ov.wickets} wicket(s)`}
                      />
                    ))}
                  </div>
                )}
                <span className="text-[10px] font-bold text-slate-300 tabular-nums mb-0.5">
                  {ov.runs}
                </span>
                <div
                  style={{ height: `${heightPct}%` }}
                  className={`w-full max-w-[32px] rounded-t-md transition-all ${barColor} ${
                    isHovered ? 'brightness-125 ring-1 ring-white/40' : ''
                  }`}
                />
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pt-1 text-[10px] text-slate-500 tabular-nums">
          {overs.map((ov) => (
            <span key={ov.over} className="min-w-[26px] flex-1 text-center">
              {ov.over}
            </span>
          ))}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          {hoveredOver ? (
            <span className="text-slate-200 tabular-nums">
              <strong>Over {hoveredOver.over}</strong> ({hoveredOver.bowler}):{' '}
              <strong className="text-emerald-300">{hoveredOver.runs} runs</strong>, {hoveredOver.wickets} wkt — [{hoveredOver.balls.join(' ')}]
            </span>
          ) : (
            <span className="flex items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> 6–10
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-400" /> 11+
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-red-500" /> Wicket
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Worm Chart */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-bold text-white">Worm — Cumulative Score</h3>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: match?.teamAColor || '#3b82f6' }} />
              {inn1?.battingTeam}
            </span>
            {hasInn2 && (
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: match?.teamBColor || '#f59e0b' }} />
                {inn2?.battingTeam}
              </span>
            )}
          </div>
        </div>

        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Cumulative runs worm chart">
          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padT + plotH * (1 - t);
            const label = Math.round(maxWormRuns * t);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray="3 4" />
                <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b">
                  {label}
                </text>
              </g>
            );
          })}

          {/* X-axis ticks */}
          {[0, 5, 10, 15, maxWormOver]
            .filter((v, i, arr) => v <= maxWormOver && arr.indexOf(v) === i)
            .map((ov) => (
              <text key={ov} x={xFor(ov)} y={H - 8} textAnchor="middle" fontSize="9" fill="#64748b">
                {ov}
              </text>
            ))}

          {/* Innings 1 line */}
          <polyline
            fill="none"
            stroke={match?.teamAColor || '#3b82f6'}
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={toPolyline(worm1)}
          />
          {worm1.map(
            (p) =>
              p.wickets > 0 && (
                <circle
                  key={`w1-${p.over}`}
                  cx={xFor(p.over)}
                  cy={yFor(p.total)}
                  r="4"
                  fill="#ef4444"
                  stroke="#090e1a"
                  strokeWidth="1.5"
                />
              ),
          )}

          {/* Innings 2 line */}
          {hasInn2 && (
            <>
              <polyline
                fill="none"
                stroke={match?.teamBColor || '#f59e0b'}
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={toPolyline(worm2)}
              />
              {worm2.map(
                (p) =>
                  p.wickets > 0 && (
                    <circle
                      key={`w2-${p.over}`}
                      cx={xFor(p.over)}
                      cy={yFor(p.total)}
                      r="4"
                      fill="#ef4444"
                      stroke="#090e1a"
                      strokeWidth="1.5"
                    />
                  ),
              )}
            </>
          )}
        </svg>
      </div>

      {/* Scoring Breakdown */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center gap-2 mb-3">
          <PieChart className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-bold text-white">Delivery Breakdown ({activeInn?.battingTeam})</h3>
        </div>

        <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-slate-950 mb-3">
          {breakdown.map(
            (item) =>
              item.pct > 0 && (
                <div
                  key={item.label}
                  style={{ width: `${item.pct}%` }}
                  className={`${item.color} transition-all`}
                  title={`${item.label}: ${item.count} (${item.pct}%)`}
                />
              ),
          )}
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center tabular-nums">
          {breakdown.map((item) => (
            <div key={item.label} className="rounded-xl bg-slate-950/60 border border-slate-800/70 p-2">
              <div className="flex items-center justify-center gap-1 text-[10px] text-slate-400">
                <span className={`h-2 w-2 rounded-full ${item.color}`} />
                {item.label}
              </div>
              <div className="text-sm font-bold text-white mt-0.5">{item.count}</div>
              <div className="text-[10px] text-slate-500">{item.pct}%</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

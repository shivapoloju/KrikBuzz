import React from 'react';
import { Trophy, Users, Sparkles, Flame } from 'lucide-react';

function ballBadgeClass(label, isWicket) {
  if (isWicket || label === 'W') {
    return 'bg-red-500/20 text-red-300 border-red-500/40 ring-1 ring-red-500/20';
  }
  if (label === '6') {
    return 'bg-amber-500/20 text-amber-200 border-amber-400/50 font-bold';
  }
  if (label === '4') {
    return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50 font-bold';
  }
  if (label.includes('WD') || label.includes('NB') || label.includes('wd')) {
    return 'bg-sky-500/15 text-sky-300 border-sky-400/40';
  }
  if (label === '0') {
    return 'bg-slate-800/80 text-slate-400 border-slate-700/80';
  }
  return 'bg-slate-800 text-slate-100 border-slate-700';
}

export default function Scoreboard({ match, scorecard, inningsSummaries, viewers }) {
  if (!scorecard) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 animate-pulse">
        <div className="h-4 w-40 rounded bg-slate-800 mb-4" />
        <div className="h-12 w-56 rounded bg-slate-800 mb-3" />
        <div className="h-4 w-72 rounded bg-slate-800" />
      </section>
    );
  }

  const inn1 = scorecard.innings?.[1];
  const activeInn = scorecard.innings?.[scorecard.currentInnings];
  const strikerStats = activeInn?.batters?.find((b) => b.name === scorecard.striker);
  const nonStrikerStats = activeInn?.batters?.find((b) => b.name === scorecard.nonStriker);
  const bowlerStats = activeInn?.bowlers?.find((bw) => bw.name === scorecard.bowler);

  const isTeamABatting = scorecard.battingTeam === match?.teamA;
  const battingColor = isTeamABatting ? match?.teamAColor : match?.teamBColor;

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden rounded-2xl border border-slate-800/90 bg-gradient-to-br from-slate-900 via-[#0d1526] to-slate-950 shadow-xl"
    >
      {/* Subtle pitch glow */}
      <div
        className="pointer-events-none absolute -top-20 -right-20 h-56 w-56 rounded-full blur-3xl opacity-15"
        style={{ backgroundColor: battingColor || '#10b981' }}
      />

      <div className="relative p-4 sm:p-5">
        {/* Match meta strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-300 border border-emerald-500/30">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-live-dot" />
              {scorecard.status === 'completed' ? 'RESULT' : 'LIVE'}
            </span>
            <span className="truncate font-medium text-slate-300">{match?.venue}</span>
          </div>
          <div className="flex items-center gap-3 shrink-0 tabular-nums">
            <span className="inline-flex items-center gap-1 text-slate-400" title="Fans watching live">
              <Users className="h-3.5 w-3.5 text-emerald-400" />
              {viewers || match?.viewers || 1} watching
            </span>
            <span className="hidden sm:inline text-slate-500">seq #{scorecard.lastSeq}</span>
          </div>
        </div>

        {/* Main score line */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div aria-live="polite" aria-atomic="true">
            <div className="flex items-center gap-2 mb-1">
              <span
                className="h-2.5 w-2.5 rounded-full ring-2 ring-white/15"
                style={{ backgroundColor: battingColor || '#10b981' }}
              />
              <span className="text-sm font-semibold tracking-wide text-slate-200 uppercase">
                {scorecard.battingTeam}
              </span>
              <span className="text-xs text-slate-500">
                Innings {scorecard.currentInnings} · vs {scorecard.bowlingTeam}
              </span>
            </div>

            <div className="flex items-baseline gap-3">
              <span className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white tabular-nums">
                {scorecard.runs}/{scorecard.wickets}
              </span>
              <span className="text-lg sm:text-xl font-medium text-slate-300 tabular-nums">
                ({scorecard.overs}
                <span className="text-slate-500 text-sm"> / {scorecard.maxOvers}</span>)
              </span>
            </div>

            {/* Innings 1 recap when chasing */}
            {scorecard.currentInnings === 2 && inn1 && (
              <p className="mt-1 text-xs text-slate-400 tabular-nums">
                {inn1.battingTeam}: <span className="text-slate-200 font-semibold">{inn1.runs}/{inn1.wickets}</span> ({inn1.overs})
                {scorecard.resultText ? (
                  <span className="ml-2 text-amber-300 font-semibold">· {scorecard.resultText}</span>
                ) : (
                  <span className="ml-2 text-emerald-300 font-medium">
                    · Need {scorecard.runsNeeded} off {scorecard.ballsRemaining} balls
                  </span>
                )}
              </p>
            )}
          </div>

          {/* Rate pills */}
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-2 text-center min-w-[74px]">
              <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">CRR</div>
              <div className="text-base font-bold text-white tabular-nums">{scorecard.runRate}</div>
            </div>
            {scorecard.target !== null && (
              <>
                <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-2 text-center min-w-[74px]">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">Target</div>
                  <div className="text-base font-bold text-amber-300 tabular-nums">{scorecard.target}</div>
                </div>
                <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-2 text-center min-w-[74px]">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">RRR</div>
                  <div className="text-base font-bold text-emerald-300 tabular-nums">
                    {scorecard.requiredRunRate ?? '—'}
                  </div>
                </div>
              </>
            )}
            <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-3 py-2 text-center min-w-[74px]">
              <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">P&apos;ship</div>
              <div className="text-base font-bold text-slate-200 tabular-nums">
                {scorecard.currentPartnership?.runs ?? 0}
                <span className="text-xs font-normal text-slate-500">
                  ({scorecard.currentPartnership?.balls ?? 0})
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Batters & Bowler strip */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2 pt-3 border-t border-slate-800/80 text-sm">
          <div className="flex items-center justify-between rounded-xl bg-slate-900/60 border border-slate-800/70 px-3 py-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Flame className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span className="font-semibold text-white truncate">{scorecard.striker}*</span>
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                SR {strikerStats?.strikeRate ?? '0.0'} · {strikerStats?.fours ?? 0}×4 {strikerStats?.sixes ?? 0}×6
              </div>
            </div>
            <div className="text-right tabular-nums shrink-0 pl-2">
              <span className="font-bold text-white">{strikerStats?.runs ?? 0}</span>
              <span className="text-xs text-slate-400"> ({strikerStats?.balls ?? 0})</span>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-slate-900/40 border border-slate-800/50 px-3 py-2">
            <div className="min-w-0">
              <div className="font-medium text-slate-200 truncate">{scorecard.nonStriker}</div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                SR {nonStrikerStats?.strikeRate ?? '0.0'} · {nonStrikerStats?.fours ?? 0}×4 {nonStrikerStats?.sixes ?? 0}×6
              </div>
            </div>
            <div className="text-right tabular-nums shrink-0 pl-2">
              <span className="font-bold text-slate-200">{nonStrikerStats?.runs ?? 0}</span>
              <span className="text-xs text-slate-400"> ({nonStrikerStats?.balls ?? 0})</span>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-slate-900/60 border border-slate-800/70 px-3 py-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Bowling</div>
              <div className="font-semibold text-slate-100 truncate">{scorecard.bowler}</div>
            </div>
            <div className="text-right tabular-nums shrink-0 pl-2">
              <div className="font-bold text-emerald-300">
                {bowlerStats?.wickets ?? 0}/{bowlerStats?.runs ?? 0}
              </div>
              <div className="text-[11px] text-slate-400">
                {bowlerStats?.overs ?? '0.0'} ov · ec {bowlerStats?.economy ?? '0.00'}
              </div>
            </div>
          </div>
        </div>

        {/* Recent deliveries ribbon */}
        {scorecard.recentBalls?.length > 0 && (
          <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-0.5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 shrink-0">
              Recent
            </span>
            <div className="flex items-center gap-1.5">
              {scorecard.recentBalls.map((b) => (
                <span
                  key={b.seq}
                  title={`Over ${b.overBall} (seq #${b.seq})`}
                  className={`inline-flex h-7 min-w-[28px] px-1.5 items-center justify-center rounded-full border text-xs tabular-nums transition-transform ${ballBadgeClass(b.label, b.isWicket)}`}
                >
                  {b.label}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Live Win Probability Bar (deterministic model from scorecard state) */}
        {scorecard.winProbability && (
          <div className="mt-3.5 pt-3 border-t border-slate-800/70">
            <div className="flex items-center justify-between text-[11px] mb-1.5 tabular-nums">
              <span className="font-semibold text-slate-200">
                {match?.teamAShort || scorecard.winProbability.teamA}{' '}
                <strong className="text-sky-300">{scorecard.winProbability.teamAPct}%</strong>
              </span>
              <span className="text-[10px] uppercase tracking-wider text-slate-500">
                Live Win Probability
              </span>
              <span className="font-semibold text-slate-200">
                <strong className="text-amber-300">{scorecard.winProbability.teamBPct}%</strong>{' '}
                {match?.teamBShort || scorecard.winProbability.teamB}
              </span>
            </div>
            <div className="h-2 w-full rounded-full overflow-hidden flex bg-slate-800/90">
              <div
                style={{
                  width: `${scorecard.winProbability.teamAPct}%`,
                  backgroundColor: match?.teamAColor || '#2563eb',
                }}
                className="h-full transition-all duration-700 ease-out"
              />
              <div
                style={{
                  width: `${scorecard.winProbability.teamBPct}%`,
                  backgroundColor: match?.teamBColor || '#eab308',
                }}
                className="h-full transition-all duration-700 ease-out"
              />
            </div>
          </div>
        )}

        {/* G2: Innings summary highlight banner */}
        {inningsSummaries?.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
            {inningsSummaries.slice(-1).map((sum) => (
              <div key={sum.innings}>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300 mb-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    Innings {sum.innings} AI Summary — {sum.battingTeam} {sum.runs}/{sum.wickets} ({sum.overs})
                  </span>
                </div>
                <ul className="space-y-1 text-xs text-slate-200">
                  {sum.highlights.map((h, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <Trophy className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

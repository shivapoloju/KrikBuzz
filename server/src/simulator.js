import { config } from './config.js';
import { rowToBall, withTransaction } from './db.js';
import {
  DEMO_ROSTER,
  SECOND_ROSTER,
  computeNextBattingState,
  scorePrediction,
} from './cricket.js';
import { generateBallCommentary, generateInningsSummary } from './ai.js';

const WICKET_KINDS = ['caught', 'caught', 'bowled', 'lbw', 'caught', 'stumped', 'run out'];

function pickWeightedOutcome(overNum, isChasePressure) {
  const r = Math.random();
  // Slightly more explosive in powerplay/death overs
  const aggressive = overNum <= 6 || overNum >= 16 || isChasePressure;
  if (r < (aggressive ? 0.24 : 0.30)) return { kind: '0' };
  if (r < (aggressive ? 0.56 : 0.65)) return { kind: '1' };
  if (r < 0.72) return { kind: '2' };
  if (r < 0.74) return { kind: '3' };
  if (r < (aggressive ? 0.85 : 0.83)) return { kind: '4' };
  if (r < (aggressive ? 0.91 : 0.88)) return { kind: '6' };
  if (r < 0.955) return { kind: 'W' };
  if (r < 0.985) return { kind: 'WD' };
  return { kind: 'NB' };
}

function buildDeliveryFromOutcome(outcomeKind, striker, nonStriker) {
  switch (outcomeKind) {
    case '0':
      return { batterRuns: 0, extraRuns: 0, totalRuns: 0, extraType: null, isLegal: 1, isWicket: 0, wicketKind: null, dismissedPlayer: null, label: '0' };
    case '1':
      return { batterRuns: 1, extraRuns: 0, totalRuns: 1, extraType: null, isLegal: 1, isWicket: 0, wicketKind: null, dismissedPlayer: null, label: '1' };
    case '2':
      return { batterRuns: 2, extraRuns: 0, totalRuns: 2, extraType: null, isLegal: 1, isWicket: 0, wicketKind: null, dismissedPlayer: null, label: '2' };
    case '3':
      return { batterRuns: 3, extraRuns: 0, totalRuns: 3, extraType: null, isLegal: 1, isWicket: 0, wicketKind: null, dismissedPlayer: null, label: '3' };
    case '4':
      return { batterRuns: 4, extraRuns: 0, totalRuns: 4, extraType: null, isLegal: 1, isWicket: 0, wicketKind: null, dismissedPlayer: null, label: '4' };
    case '6':
      return { batterRuns: 6, extraRuns: 0, totalRuns: 6, extraType: null, isLegal: 1, isWicket: 0, wicketKind: null, dismissedPlayer: null, label: '6' };
    case 'W': {
      const wicketKind = WICKET_KINDS[Math.floor(Math.random() * WICKET_KINDS.length)];
      const dismissedPlayer = wicketKind === 'run out' && Math.random() < 0.4 ? nonStriker : striker;
      return { batterRuns: 0, extraRuns: 0, totalRuns: 0, extraType: null, isLegal: 1, isWicket: 1, wicketKind, dismissedPlayer, label: 'W' };
    }
    case 'WD': {
      const extraRuns = Math.random() < 0.12 ? 2 : 1;
      return { batterRuns: 0, extraRuns, totalRuns: extraRuns, extraType: 'WD', isLegal: 0, isWicket: 0, wicketKind: null, dismissedPlayer: null, label: extraRuns > 1 ? `${extraRuns}wd` : 'WD' };
    }
    case 'NB': {
      const batterRuns = Math.random() < 0.3 ? 4 : Math.random() < 0.45 ? 1 : 0;
      const totalRuns = 1 + batterRuns;
      return { batterRuns, extraRuns: 1, totalRuns, extraType: 'NB', isLegal: 0, isWicket: 0, wicketKind: null, dismissedPlayer: null, label: batterRuns > 0 ? `NB+${batterRuns}` : 'NB' };
    }
    default:
      return { batterRuns: 1, extraRuns: 0, totalRuns: 1, extraType: null, isLegal: 1, isWicket: 0, wicketKind: null, dismissedPlayer: null, label: '1' };
  }
}

export function seedMatches(db) {
  const now = Date.now();
  const existsDemo = db.prepare('SELECT id FROM matches WHERE id = ?').get('demo');
  if (!existsDemo) {
    db.prepare(`
      INSERT INTO matches (
        id, title, short_title, venue, format, max_overs,
        team_a, team_b, team_a_short, team_b_short, team_a_color, team_b_color,
        toss, status, current_cycle, batting_first, roster_json, sim_paused, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'demo',
      'India vs Australia · 1st T20I',
      'IND vs AUS',
      'Wankhede Stadium, Mumbai',
      'T20',
      20,
      'India',
      'Australia',
      'IND',
      'AUS',
      '#2563eb',
      '#eab308',
      'India won the toss and elected to bat first',
      'live',
      1,
      'India',
      JSON.stringify(DEMO_ROSTER),
      0,
      now,
      now,
    );
  }

  const existsSecond = db.prepare('SELECT id FROM matches WHERE id = ?').get('mi-csk');
  if (!existsSecond) {
    db.prepare(`
      INSERT INTO matches (
        id, title, short_title, venue, format, max_overs,
        team_a, team_b, team_a_short, team_b_short, team_a_color, team_b_color,
        toss, status, current_cycle, batting_first, roster_json, sim_paused, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'mi-csk',
      'Mumbai Indians vs Chennai Super Kings',
      'MI vs CSK',
      'M. A. Chidambaram Stadium, Chennai',
      'T20',
      20,
      'Mumbai Indians',
      'Chennai Super Kings',
      'MI',
      'CSK',
      '#0284c7',
      '#facc15',
      'Chennai Super Kings won the toss and elected to bowl first',
      'live',
      1,
      'Mumbai Indians',
      JSON.stringify(SECOND_ROSTER),
      1,
      now,
      now,
    );
  }
}

export function getLeaderboard(db, matchId) {
  const rows = db
    .prepare(`
      SELECT
        u.id AS user_id,
        u.name AS name,
        COALESCE(SUM(CASE WHEN p.scored = 1 THEN p.points ELSE 0 END), 0) AS points,
        COALESCE(SUM(CASE WHEN p.scored = 1 AND p.points = 10 THEN 1 ELSE 0 END), 0) AS exact_hits,
        COALESCE(SUM(CASE WHEN p.scored = 1 AND p.points = 3 THEN 1 ELSE 0 END), 0) AS adjacent_hits,
        COUNT(p.id) AS total_predictions,
        COALESCE(SUM(CASE WHEN p.scored = 1 THEN 1 ELSE 0 END), 0) AS scored_predictions
      FROM predictions p
      JOIN users u ON u.id = p.user_id
      WHERE p.match_id = ?
      GROUP BY u.id, u.name
      ORDER BY points DESC, exact_hits DESC, scored_predictions ASC, u.name ASC
    `)
    .all(matchId);

  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row.user_id,
    name: row.name,
    points: Number(row.points),
    exactHits: Number(row.exact_hits),
    adjacentHits: Number(row.adjacent_hits),
    totalPredictions: Number(row.total_predictions),
    scoredPredictions: Number(row.scored_predictions),
  }));
}

export function getMatchCycleBalls(db, matchRow) {
  return db
    .prepare('SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC')
    .all(matchRow.id, matchRow.current_cycle)
    .map(rowToBall);
}

export function getMatchRow(db, matchId) {
  return db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
}

export function getInningsSummaries(db, matchId, cycle) {
  return db
    .prepare(
      'SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC',
    )
    .all(matchId, cycle)
    .map((r) => ({
      innings: r.innings,
      battingTeam: r.batting_team,
      runs: r.runs,
      wickets: r.wickets,
      overs: r.overs_text,
      highlights: JSON.parse(r.highlights_json),
      summaryText: r.summary_text,
      source: r.source,
      createdAt: r.created_at,
    }));
}

export function scoreCompletedOver(db, matchId, cycle, innings, overNum) {
  const overRunsRow = db
    .prepare(
      'SELECT COALESCE(SUM(total_runs), 0) AS runs FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?',
    )
    .get(matchId, cycle, innings, overNum);
  const actualRuns = Number(overRunsRow?.runs || 0);

  const pending = db
    .prepare(
      'SELECT id, bucket FROM predictions WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND scored = 0',
    )
    .all(matchId, cycle, innings, overNum);

  if (pending.length === 0) return { scoredCount: 0, actualRuns };

  const updateStmt = db.prepare(
    'UPDATE predictions SET actual_runs = ?, actual_bucket = ?, points = ?, scored = 1 WHERE id = ?',
  );
  for (const pred of pending) {
    const { actualBucket, points } = scorePrediction(pred.bucket, actualRuns);
    updateStmt.run(actualRuns, actualBucket, points, pred.id);
  }
  return { scoredCount: pending.length, actualRuns };
}

export class MatchSimulator {
  constructor(db, pubsub) {
    this.db = db;
    this.pubsub = pubsub;
    this.timers = new Map();
    this.cooldownTicks = new Map();
  }

  /**
   * Simulates and persists one delivery atomically, fans it out IMMEDIATELY via pub/sub,
   * then asynchronously generates AI commentary (M6a: never blocks live feed!)
   */
  async simulateOneBall(matchId, forcedEvent = 'random', { skipCommentaryAsync = false } = {}) {
    const result = withTransaction(this.db, () => {
      const matchRow = getMatchRow(this.db, matchId);
      if (!matchRow) return null;

      let cycleBalls = getMatchCycleBalls(this.db, matchRow);
      let state = computeNextBattingState(matchRow, cycleBalls);

      // If match finished, rotate to next cycle while keeping seq monotonically increasing
      if (state.matchCompleted) {
        const nextCycle = matchRow.current_cycle + 1;
        this.db
          .prepare('UPDATE matches SET current_cycle = ?, status = ?, updated_at = ? WHERE id = ?')
          .run(nextCycle, 'live', Date.now(), matchId);
        matchRow.current_cycle = nextCycle;
        cycleBalls = [];
        state = computeNextBattingState(matchRow, cycleBalls);
      }

      const maxSeqRow = this.db
        .prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM balls WHERE match_id = ?')
        .get(matchId);
      const nextSeq = Number(maxSeqRow?.max_seq || 0) + 1;

      const innings = state.currentInnings;
      const activeInn = state.scorecard.innings[innings];
      const legalBefore = activeInn.legalBalls;
      const overNum = Math.floor(legalBefore / 6) + 1;
      const ballInOver = (legalBefore % 6) + 1;

      const isChasePressure =
        innings === 2 && state.scorecard.requiredRunRate && Number(state.scorecard.requiredRunRate) >= 9.5;
      const outcomeKind =
        forcedEvent && forcedEvent !== 'random'
          ? forcedEvent
          : pickWeightedOutcome(overNum, isChasePressure).kind;

      const delivery = buildDeliveryFromOutcome(outcomeKind, state.striker, state.nonStriker);
      const legalAfter = legalBefore + delivery.isLegal;
      const now = Date.now();

      this.db
        .prepare(`
          INSERT INTO balls (
            match_id, seq, cycle, innings, over_num, ball_in_over, legal_ball_count,
            batting_team, bowling_team, striker, non_striker, bowler,
            batter_runs, extra_runs, total_runs, extra_type,
            is_legal, is_wicket, wicket_kind, dismissed_player, label,
            commentary, commentary_source, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          matchId,
          nextSeq,
          matchRow.current_cycle,
          innings,
          overNum,
          ballInOver,
          legalAfter,
          state.scorecard.battingTeam,
          state.scorecard.bowlingTeam,
          state.striker,
          state.nonStriker,
          state.bowler,
          delivery.batterRuns,
          delivery.extraRuns,
          delivery.totalRuns,
          delivery.extraType,
          delivery.isLegal,
          delivery.isWicket,
          delivery.wicketKind,
          delivery.dismissedPlayer,
          delivery.label,
          '',
          'pending',
          now,
        );

      const inserted = this.db
        .prepare('SELECT * FROM balls WHERE match_id = ? AND seq = ?')
        .get(matchId, nextSeq);
      const ball = rowToBall(inserted);

      // Recompute state after delivery
      const updatedBalls = [...cycleBalls, ball];
      const postState = computeNextBattingState(matchRow, updatedBalls);

      const overCompleted = delivery.isLegal === 1 && legalAfter % 6 === 0;
      let scoredInfo = null;
      if (overCompleted) {
        scoredInfo = scoreCompletedOver(this.db, matchId, matchRow.current_cycle, innings, overNum);
      }

      const prevInnCompleted = state.scorecard.innings[innings].completed;
      const nowInnCompleted = postState.scorecard.innings[innings].completed;
      const inningsJustEnded = !prevInnCompleted && nowInnCompleted;

      this.db
        .prepare('UPDATE matches SET status = ?, updated_at = ? WHERE id = ?')
        .run(postState.matchCompleted ? 'completed' : 'live', now, matchId);

      return {
        ball,
        scorecard: postState.scorecard,
        cycle: matchRow.current_cycle,
        overCompleted,
        overNum,
        innings,
        scoredInfo,
        inningsJustEnded,
        endedInningsStats: inningsJustEnded ? postState.scorecard.innings[innings] : null,
      };
    });

    if (!result) return null;

    // 1. IMMEDIATE pub/sub fan-out — NEVER waits for LLM!
    await this.pubsub.publish(`match:${matchId}`, {
      type: 'ball',
      ...result.ball,
      ball: result.ball,
      scorecard: result.scorecard,
      isReplay: false,
    });

    // 2. If over completed, publish updated leaderboard right away
    if (result.overCompleted) {
      const leaderboard = getLeaderboard(this.db, matchId);
      await this.pubsub.publish(`match:${matchId}`, {
        type: 'leaderboard',
        matchId,
        innings: result.innings,
        over: result.overNum,
        actualRuns: result.scoredInfo?.actualRuns ?? 0,
        leaderboard,
      });
    }

    // 3. Fire-and-forget AI commentary (M6a)
    if (!skipCommentaryAsync) {
      this._generateAndBroadcastCommentary(matchId, result.ball, result.scorecard);
    }

    // 4. Fire-and-forget AI innings summary with 3 highlights (G2)
    if (result.inningsJustEnded && result.endedInningsStats) {
      this._generateAndBroadcastInningsSummary(
        matchId,
        result.cycle,
        result.innings,
        result.endedInningsStats,
      );
    }

    return result;
  }

  _generateAndBroadcastCommentary(matchId, ball, scorecard) {
    generateBallCommentary(ball, scorecard)
      .then(({ commentary, source }) => {
        try {
          this.db
            .prepare(
              'UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?',
            )
            .run(commentary, source, matchId, ball.seq);
          return this.pubsub.publish(`match:${matchId}`, {
            type: 'commentary',
            matchId,
            seq: ball.seq,
            commentary,
            commentarySource: source,
          });
        } catch {
          return undefined;
        }
      })
      .catch(() => {});
  }

  _generateAndBroadcastInningsSummary(matchId, cycle, innings, inningsStats) {
    generateInningsSummary(inningsStats, innings)
      .then(({ summaryText, highlights, source }) => {
        const now = Date.now();
        try {
          this.db
            .prepare(`
              INSERT OR REPLACE INTO innings_summaries (
                match_id, cycle, innings, batting_team, runs, wickets, overs_text,
                highlights_json, summary_text, source, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `)
            .run(
              matchId,
              cycle,
              innings,
              inningsStats.battingTeam,
              inningsStats.runs,
              inningsStats.wickets,
              inningsStats.overs,
              JSON.stringify(highlights),
              summaryText,
              source,
              now,
            );
          return this.pubsub.publish(`match:${matchId}`, {
            type: 'innings_summary',
            matchId,
            cycle,
            summary: {
              innings,
              battingTeam: inningsStats.battingTeam,
              runs: inningsStats.runs,
              wickets: inningsStats.wickets,
              overs: inningsStats.overs,
              highlights,
              summaryText,
              source,
              createdAt: now,
            },
          });
        } catch {
          return undefined;
        }
      })
      .catch(() => {});
  }

  async seedInitialBallsIfEmpty(matchId, targetBalls = 18) {
    const countRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM balls WHERE match_id = ?')
      .get(matchId);
    if (Number(countRow?.cnt || 0) > 0) return;

    const scriptedEvents = ['1', '0', '4', '1', '2', '6', '0', '4', 'W', '1', '0', '2', '4', '1', 'WD', '0', '6', '1', '1'];
    for (let i = 0; i < Math.min(targetBalls, scriptedEvents.length); i++) {
      const res = await this.simulateOneBall(matchId, scriptedEvents[i], { skipCommentaryAsync: true });
      if (res) {
        const { commentary, source } = await generateBallCommentary(res.ball, res.scorecard);
        this.db
          .prepare('UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?')
          .run(commentary, source, matchId, res.ball.seq);
      }
    }
  }

  async resetMatchCycle(matchId) {
    const matchRow = getMatchRow(this.db, matchId);
    if (!matchRow) return null;
    const nextCycle = matchRow.current_cycle + 1;
    this.db
      .prepare('UPDATE matches SET current_cycle = ?, status = ?, updated_at = ? WHERE id = ?')
      .run(nextCycle, 'live', Date.now(), matchId);
    const updatedRow = getMatchRow(this.db, matchId);
    const state = computeNextBattingState(updatedRow, []);
    await this.pubsub.publish(`match:${matchId}`, {
      type: 'match_cycle',
      matchId,
      cycle: nextCycle,
      scorecard: state.scorecard,
    });
    return state.scorecard;
  }

  startAutoSim(matchId, intervalMs = config.simIntervalMs) {
    this.stopAutoSim(matchId);
    this.db.prepare('UPDATE matches SET sim_paused = 0 WHERE id = ?').run(matchId);

    const timer = setInterval(async () => {
      try {
        const matchRow = getMatchRow(this.db, matchId);
        if (!matchRow || matchRow.sim_paused) return;

        // If match just completed, pause for 3 ticks so fans see result before looping
        if (matchRow.status === 'completed') {
          const left = this.cooldownTicks.get(matchId) ?? 3;
          if (left > 0) {
            this.cooldownTicks.set(matchId, left - 1);
            return;
          }
          this.cooldownTicks.delete(matchId);
        }

        await this.simulateOneBall(matchId, 'random');
      } catch (err) {
        console.error(`[sim:${matchId}] error:`, err.message);
      }
    }, Math.max(500, intervalMs));

    timer.unref?.();
    this.timers.set(matchId, timer);
  }

  stopAutoSim(matchId) {
    const existing = this.timers.get(matchId);
    if (existing) {
      clearInterval(existing);
      this.timers.delete(matchId);
    }
    this.db.prepare('UPDATE matches SET sim_paused = 1 WHERE id = ?').run(matchId);
  }

  stopAll() {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
  }
}

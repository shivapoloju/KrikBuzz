import crypto from 'node:crypto';
import express from 'express';
import { config, getAiProviderName } from './config.js';
import { hashPassword, verifyPassword, signToken } from './auth.js';
import { rowToBall } from './db.js';
import {
  BUCKETS,
  isValidBucket,
  computeNextBattingState,
  isOverPredictionLocked,
  buildStatsSnapshot,
} from './cricket.js';
import {
  getLeaderboard,
  getMatchCycleBalls,
  getMatchRow,
  getInningsSummaries,
} from './simulator.js';
import { moderateChatMessage, answerMatchQuestion } from './ai.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class SlidingWindowRateLimiter {
  constructor(limit, windowMs) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.hits = new Map();
  }

  check(key) {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const prev = this.hits.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);
    if (active.length >= this.limit) {
      const retryAfterMs = Math.max(200, this.windowMs - (now - active[0]));
      this.hits.set(key, active);
      return { allowed: false, retryAfterSec: Math.ceil(retryAfterMs / 1000) };
    }
    active.push(now);
    this.hits.set(key, active);
    return { allowed: true, remaining: this.limit - active.length };
  }
}

export function createApiRouter({ db, auth, simulator, pubsub, wsHub }) {
  const router = express.Router();
  const chatLimiter = new SlidingWindowRateLimiter(5, 10_000);
  const reactionLimiter = new SlidingWindowRateLimiter(12, 10_000);
  const ALLOWED_REACTIONS = new Set(['🔥', '6️⃣', '💀', '👏', '😱', '🏏']);

  function getPollPayload(matchRow, userId = null) {
    const pollId = `match-winner-c${matchRow.current_cycle}`;
    const options = [
      { id: 'team_a', label: `${matchRow.team_a} wins` },
      { id: 'team_b', label: `${matchRow.team_b} wins` },
      { id: 'thriller', label: 'Last-over thriller' },
    ];
    const countsRows = db
      .prepare('SELECT option_id, COUNT(*) AS cnt FROM poll_votes WHERE match_id = ? AND poll_id = ? GROUP BY option_id')
      .all(matchRow.id, pollId);
    const countsMap = new Map(countsRows.map((r) => [r.option_id, Number(r.cnt)]));
    const totalVotes = Array.from(countsMap.values()).reduce((a, b) => a + b, 0);

    let myVote = null;
    if (userId) {
      const myRow = db
        .prepare('SELECT option_id FROM poll_votes WHERE match_id = ? AND poll_id = ? AND user_id = ?')
        .get(matchRow.id, pollId, userId);
      myVote = myRow?.option_id || null;
    }

    return {
      pollId,
      question: 'Who takes this match from here?',
      totalVotes,
      myVote,
      options: options.map((o) => {
        const votes = countsMap.get(o.id) || 0;
        const pct = totalVotes > 0 ? Math.round((votes * 100) / totalVotes) : 0;
        return { ...o, votes, pct };
      }),
    };
  }

  // -------------------------------------------------------------------------
  // Health Check
  // -------------------------------------------------------------------------
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      instanceId: config.instanceId,
      pubsub: pubsub.mode,
      aiProvider: getAiProviderName(),
      wsConnections: wsHub?.getTotalConnections?.() || 0,
      uptimeSec: Math.floor(process.uptime()),
    });
  });

  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------
  router.post('/auth/signup', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim();

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    if (name.length < 2 || name.length > 60) {
      return res.status(400).json({ error: 'Name must be between 2 and 60 characters' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const id = crypto.randomUUID();
    const now = Date.now();
    // Security: signup ALWAYS assigns 'fan' role regardless of request body
    const role = 'fan';
    const passwordHash = hashPassword(password);

    db.prepare(
      'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, email, name, passwordHash, role, now);

    const user = { id, email, name, role };
    const token = signToken({ sub: id, email, name, role });
    return res.status(201).json({ token, user });
  });

  router.post('/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const row = db
      .prepare('SELECT id, email, name, password_hash, role FROM users WHERE email = ?')
      .get(email);
    if (!row || !verifyPassword(password, row.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = { id: row.id, email: row.email, name: row.name, role: row.role };
    const token = signToken({ sub: row.id, email: row.email, name: row.name, role: row.role });
    return res.json({ token, user });
  });

  router.get('/auth/me', auth.requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // -------------------------------------------------------------------------
  // Matches & Balls
  // -------------------------------------------------------------------------
  function serializeMatch(row) {
    const cycleBalls = getMatchCycleBalls(db, row);
    const state = computeNextBattingState(row, cycleBalls);
    const summaries = getInningsSummaries(db, row.id, row.current_cycle);
    return {
      id: row.id,
      title: row.title,
      shortTitle: row.short_title,
      venue: row.venue,
      format: row.format,
      maxOvers: row.max_overs,
      teamA: row.team_a,
      teamB: row.team_b,
      teamAShort: row.team_a_short,
      teamBShort: row.team_b_short,
      teamAColor: row.team_a_color,
      teamBColor: row.team_b_color,
      toss: row.toss,
      status: state.scorecard.status,
      simPaused: Boolean(row.sim_paused),
      cycle: row.current_cycle,
      viewers: wsHub?.getViewerCount?.(row.id) || 0,
      scorecard: state.scorecard,
      inningsSummaries: summaries,
      updatedAt: row.updated_at,
    };
  }

  router.get('/matches', (_req, res) => {
    const rows = db.prepare("SELECT * FROM matches ORDER BY id = 'demo' DESC, created_at ASC").all();
    res.json({ matches: rows.map(serializeMatch) });
  });

  router.get('/matches/:id', (req, res) => {
    const row = getMatchRow(db, req.params.id);
    if (!row) return res.status(404).json({ error: 'Match not found' });

    const match = serializeMatch(row);
    const leaderboard = getLeaderboard(db, row.id);
    const totalBallsRow = db
      .prepare('SELECT COUNT(*) AS cnt, COALESCE(MAX(seq), 0) AS max_seq FROM balls WHERE match_id = ?')
      .get(row.id);

    res.json({
      match,
      scorecard: match.scorecard,
      inningsSummaries: match.inningsSummaries,
      leaderboard,
      totalBalls: Number(totalBallsRow?.cnt || 0),
      lastSeq: Number(totalBallsRow?.max_seq || 0),
    });
  });

  router.get('/matches/:id/balls', (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });

    const sinceRaw = req.query.since;
    let since = 0;
    if (sinceRaw !== undefined && sinceRaw !== '') {
      const parsed = Number(sinceRaw);
      if (!Number.isInteger(parsed) || parsed < 0) {
        return res.status(400).json({ error: 'Query parameter "since" must be a non-negative integer' });
      }
      since = parsed;
    }

    const rows = db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
      .all(req.params.id, since);

    const balls = rows.map(rowToBall);
    res.json({ balls, since, lastSeq: balls.length ? balls[balls.length - 1].seq : since });
  });

  // -------------------------------------------------------------------------
  // Predictions & Leaderboard
  // -------------------------------------------------------------------------
  router.post('/matches/:id/predictions', auth.requireAuth, (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = String(req.body?.bucket || '').trim();

    if (![1, 2].includes(innings)) {
      return res.status(400).json({ error: 'innings must be 1 or 2' });
    }
    if (!Number.isInteger(over) || over < 1 || over > matchRow.max_overs) {
      return res.status(400).json({ error: `over must be an integer between 1 and ${matchRow.max_overs}` });
    }
    if (!isValidBucket(bucket)) {
      return res.status(400).json({ error: `bucket must be one of: ${BUCKETS.join(', ')}` });
    }

    const cycleBalls = getMatchCycleBalls(db, matchRow);
    const state = computeNextBattingState(matchRow, cycleBalls);
    const lock = isOverPredictionLocked(state, innings, over);
    if (lock.locked) {
      return res.status(409).json({
        error: lock.reason,
        code: 'OVER_LOCKED',
        openPredictionOver: state.openPredictionOver,
        currentInnings: state.currentInnings,
      });
    }

    const existing = db
      .prepare(
        'SELECT id FROM predictions WHERE match_id = ? AND user_id = ? AND cycle = ? AND innings = ? AND over_num = ?',
      )
      .get(matchRow.id, req.user.id, matchRow.current_cycle, innings, over);
    if (existing) {
      return res.status(409).json({
        error: `You already submitted a prediction for innings ${innings}, over ${over}`,
        code: 'DUPLICATE_PREDICTION',
      });
    }

    const now = Date.now();
    const info = db
      .prepare(`
        INSERT INTO predictions (match_id, user_id, cycle, innings, over_num, bucket, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(matchRow.id, req.user.id, matchRow.current_cycle, innings, over, bucket, now);

    return res.status(201).json({
      prediction: {
        id: Number(info.lastInsertRowid),
        matchId: matchRow.id,
        userId: req.user.id,
        cycle: matchRow.current_cycle,
        innings,
        over,
        bucket,
        scored: false,
        points: null,
        actualRuns: null,
        actualBucket: null,
        createdAt: now,
      },
    });
  });

  router.get('/matches/:id/predictions/me', auth.requireAuth, (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });

    const rows = db
      .prepare(`
        SELECT * FROM predictions
        WHERE match_id = ? AND user_id = ?
        ORDER BY cycle DESC, innings DESC, over_num DESC
        LIMIT 40
      `)
      .all(matchRow.id, req.user.id);

    res.json({
      predictions: rows.map((r) => ({
        id: r.id,
        matchId: r.match_id,
        cycle: r.cycle,
        innings: r.innings,
        over: r.over_num,
        bucket: r.bucket,
        actualRuns: r.actual_runs,
        actualBucket: r.actual_bucket,
        points: r.points,
        scored: Boolean(r.scored),
        createdAt: r.created_at,
      })),
    });
  });

  router.get('/matches/:id/leaderboard', (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });
    res.json({ leaderboard: getLeaderboard(db, req.params.id) });
  });

  // -------------------------------------------------------------------------
  // Fan Chat (rate limited + AI moderated)
  // -------------------------------------------------------------------------
  router.get('/matches/:id/chat', (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
    const rows = db
      .prepare('SELECT * FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT ?')
      .all(matchRow.id, limit)
      .reverse();

    res.json({
      messages: rows.map((r) => ({
        id: r.id,
        matchId: r.match_id,
        userId: r.user_id,
        userName: r.user_name,
        userRole: r.user_role,
        text: r.text,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/matches/:id/chat', auth.requireAuth, async (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Message text is required' });
    }
    if (text.length > 300) {
      return res.status(400).json({ error: 'Message must be 300 characters or fewer' });
    }

    // AI / Policy moderation
    const moderation = await moderateChatMessage(text);
    if (!moderation.allowed) {
      return res.status(422).json({
        error: 'Message blocked by moderation',
        reason: moderation.reason,
        source: moderation.source,
      });
    }

    // Rate limit: 5 posted messages per 10 seconds per user
    const rate = chatLimiter.check(`${req.user.id}`);
    if (!rate.allowed) {
      res.set('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        error: `Rate limit exceeded (max 5 messages per 10 seconds). Try again in ${rate.retryAfterSec}s.`,
      });
    }

    const now = Date.now();
    const info = db
      .prepare(
        'INSERT INTO chat_messages (match_id, user_id, user_name, user_role, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(matchRow.id, req.user.id, req.user.name, req.user.role, text, now);

    const message = {
      id: Number(info.lastInsertRowid),
      matchId: matchRow.id,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      text,
      createdAt: now,
    };

    await pubsub.publish(`match:${matchRow.id}`, {
      type: 'chat',
      matchId: matchRow.id,
      message,
    });

    return res.status(201).json({ message, remainingInWindow: rate.remaining });
  });

  // -------------------------------------------------------------------------
  // Ask the Match (Grounded Q&A)
  // -------------------------------------------------------------------------
  router.post('/matches/:id/ask', auth.optionalAuth, async (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });

    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'Question is required' });
    }
    if (question.length > 300) {
      return res.status(400).json({ error: 'Question must be 300 characters or fewer' });
    }

    const cycleBalls = getMatchCycleBalls(db, matchRow);
    const state = computeNextBattingState(matchRow, cycleBalls);
    const snapshot = buildStatsSnapshot(matchRow, state, cycleBalls);
    const result = await answerMatchQuestion(question, snapshot);

    return res.json({
      answer: result.answer,
      grounded: Boolean(result.grounded),
      refused: Boolean(result.refused),
      source: result.source || 'grounded-local',
      facts: result.facts || [],
      asOfSeq: state.scorecard.lastSeq,
    });
  });

  // -------------------------------------------------------------------------
  // Admin Simulation Control
  // -------------------------------------------------------------------------
  router.post('/matches/:id/simulate', auth.requireAuth, auth.requireRole('admin'), async (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });

    const action = req.body?.action || 'step';
    const event = req.body?.event || 'random';
    const validEvents = ['random', '0', '1', '2', '3', '4', '6', 'W', 'WD', 'NB'];
    if (!validEvents.includes(event)) {
      return res.status(400).json({ error: `event must be one of: ${validEvents.join(', ')}` });
    }

    if (action === 'start') {
      const intervalMs = Number(req.body?.intervalMs || config.simIntervalMs);
      simulator.startAutoSim(matchRow.id, intervalMs);
      return res.json({ status: 'started', matchId: matchRow.id, intervalMs: Math.max(500, intervalMs) });
    }
    if (action === 'stop') {
      simulator.stopAutoSim(matchRow.id);
      return res.json({ status: 'stopped', matchId: matchRow.id });
    }
    if (action === 'reset') {
      const scorecard = await simulator.resetMatchCycle(matchRow.id);
      return res.json({ status: 'reset', matchId: matchRow.id, scorecard });
    }

    const count = Math.min(24, Math.max(1, Number(req.body?.count || 1)));
    const simulatedBalls = [];
    let latestScorecard = null;
    for (let i = 0; i < count; i++) {
      const out = await simulator.simulateOneBall(matchRow.id, event);
      if (out) {
        simulatedBalls.push(out.ball);
        latestScorecard = out.scorecard;
      }
    }

    return res.json({
      status: 'simulated',
      matchId: matchRow.id,
      count: simulatedBalls.length,
      balls: simulatedBalls,
      scorecard: latestScorecard,
    });
  });

  // -------------------------------------------------------------------------
  // Live Fan Reactions (realtime burst broadcast)
  // -------------------------------------------------------------------------
  router.post('/matches/:id/reactions', auth.optionalAuth, async (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });

    const emoji = String(req.body?.emoji || '').trim();
    if (!ALLOWED_REACTIONS.has(emoji)) {
      return res.status(400).json({ error: 'Unsupported reaction emoji' });
    }

    const rateKey = `react:${req.user?.id || req.ip || 'anon'}`;
    const rate = reactionLimiter.check(rateKey);
    if (!rate.allowed) {
      return res.status(429).json({ error: 'Slow down on reactions!' });
    }

    const reaction = {
      id: crypto.randomUUID(),
      emoji,
      userName: req.user?.name || 'Fan',
      ts: Date.now(),
    };

    await pubsub.publish(`match:${matchRow.id}`, {
      type: 'reaction',
      matchId: matchRow.id,
      reaction,
    });

    return res.status(201).json({ reaction });
  });

  // -------------------------------------------------------------------------
  // Live Match Poll (persistent, one vote per user per match cycle)
  // -------------------------------------------------------------------------
  router.get('/matches/:id/poll', auth.optionalAuth, (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });
    return res.json({ poll: getPollPayload(matchRow, req.user?.id || null) });
  });

  router.post('/matches/:id/poll/vote', auth.requireAuth, async (req, res) => {
    const matchRow = getMatchRow(db, req.params.id);
    if (!matchRow) return res.status(404).json({ error: 'Match not found' });

    const optionId = String(req.body?.optionId || '').trim();
    if (!['team_a', 'team_b', 'thriller'].includes(optionId)) {
      return res.status(400).json({ error: 'optionId must be team_a, team_b, or thriller' });
    }

    const pollId = `match-winner-c${matchRow.current_cycle}`;
    const existing = db
      .prepare('SELECT id FROM poll_votes WHERE match_id = ? AND user_id = ? AND poll_id = ?')
      .get(matchRow.id, req.user.id, pollId);
    if (existing) {
      return res.status(409).json({ error: 'You already voted in this poll' });
    }

    db.prepare(
      'INSERT INTO poll_votes (match_id, user_id, poll_id, option_id, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(matchRow.id, req.user.id, pollId, optionId, Date.now());

    const broadcastPoll = getPollPayload(matchRow, null);
    await pubsub.publish(`match:${matchRow.id}`, {
      type: 'poll',
      matchId: matchRow.id,
      poll: broadcastPoll,
    });

    return res.status(201).json({ poll: getPollPayload(matchRow, req.user.id) });
  });

  return router;
}

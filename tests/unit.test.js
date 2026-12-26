import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import {
  formatOvers,
  calcRunRate,
  bucketForRuns,
  scorePrediction,
  computeWinProbability,
  buildInningsStats,
  DEMO_ROSTER,
  computeNextBattingState,
  isOverPredictionLocked,
  buildStatsSnapshot,
} from '../server/src/cricket.js';
import { moderateChatMessage, deterministicAnswer } from '../server/src/ai.js';
import { hashPassword, verifyPassword, signToken, verifyToken } from '../server/src/auth.js';
import { RedisPubSub } from '../server/src/pubsub.js';

function makeMatchRow() {
  return {
    id: 'demo',
    title: 'India vs Australia',
    venue: 'Wankhede Stadium',
    format: 'T20',
    max_overs: 20,
    team_a: 'India',
    team_b: 'Australia',
    batting_first: 'India',
    current_cycle: 1,
    toss: 'India won the toss',
    roster_json: JSON.stringify(DEMO_ROSTER),
  };
}

function makeBall(overrides) {
  return {
    seq: 1,
    matchId: 'demo',
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    overBall: '0.1',
    legalBallCount: 1,
    battingTeam: 'India',
    bowlingTeam: 'Australia',
    striker: 'Rohit Sharma',
    nonStriker: 'Yashasvi Jaiswal',
    bowler: 'Mitchell Starc',
    batterRuns: 0,
    extraRuns: 0,
    totalRuns: 0,
    extraType: null,
    isLegal: true,
    isWicket: false,
    wicketKind: null,
    dismissedPlayer: null,
    label: '0',
    ...overrides,
  };
}

test('formatOvers and run rate use legal balls only', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(13), '2.1');
  assert.equal(calcRunRate(18, 12), '9.00');
  assert.equal(calcRunRate(0, 0), '0.00');
});

test('prediction bucketing and scoring rules (10 exact, 3 adjacent, 0 miss)', () => {
  assert.equal(bucketForRuns(0), '0-5');
  assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10');
  assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+');
  assert.equal(bucketForRuns(24), '11+');

  assert.equal(scorePrediction('0-5', 4).points, 10);
  assert.equal(scorePrediction('6-10', 4).points, 3);
  assert.equal(scorePrediction('11+', 4).points, 0);

  assert.equal(scorePrediction('6-10', 8).points, 10);
  assert.equal(scorePrediction('0-5', 8).points, 3);
  assert.equal(scorePrediction('11+', 8).points, 3);

  assert.equal(scorePrediction('11+', 14).points, 10);
  assert.equal(scorePrediction('6-10', 14).points, 3);
  assert.equal(scorePrediction('0-5', 14).points, 0);
});

test('buildInningsStats excludes wides from legal ball count and batter balls faced', () => {
  const balls = [
    makeBall({ seq: 1, batterRuns: 4, totalRuns: 4, label: '4' }),
    makeBall({ seq: 2, overBall: '0.2', extraType: 'WD', extraRuns: 1, totalRuns: 1, isLegal: false, label: 'WD' }),
    makeBall({ seq: 3, overBall: '0.2', legalBallCount: 2, batterRuns: 6, totalRuns: 6, label: '6' }),
    makeBall({ seq: 4, overBall: '0.3', legalBallCount: 3, isWicket: true, wicketKind: 'bowled', dismissedPlayer: 'Rohit Sharma', label: 'W' }),
  ];

  const stats = buildInningsStats(balls, 'India', 'Australia', 20);
  assert.equal(stats.runs, 11);
  assert.equal(stats.wickets, 1);
  assert.equal(stats.legalBalls, 3);
  assert.equal(stats.overs, '0.3');
  assert.equal(stats.runRate, '22.00');
  assert.equal(stats.extras.wides, 1);
  assert.equal(stats.batters['Rohit Sharma'].runs, 10);
  assert.equal(stats.batters['Rohit Sharma'].balls, 3); // wide NOT counted against batter
  assert.equal(stats.batters['Rohit Sharma'].fours, 1);
  assert.equal(stats.batters['Rohit Sharma'].sixes, 1);
  assert.equal(stats.bowlers['Mitchell Starc'].wickets, 1);
  assert.equal(stats.bowlers['Mitchell Starc'].runs, 11);
});

test('prediction locking locks immediately when an over starts and opens the next over', () => {
  const row = makeMatchRow();

  // Before any ball: over 1 is open
  const s0 = computeNextBattingState(row, []);
  assert.equal(isOverPredictionLocked(s0, 1, 1).locked, false);
  assert.equal(s0.openPredictionOver, 1);

  // After 1st ball of over 1: over 1 is locked, over 2 is open
  const s1 = computeNextBattingState(row, [makeBall({ seq: 1, over: 1, legalBallCount: 1 })]);
  assert.equal(isOverPredictionLocked(s1, 1, 1).locked, true);
  assert.equal(isOverPredictionLocked(s1, 1, 2).locked, false);
  assert.equal(s1.openPredictionOver, 2);

  // After 6th legal ball (end of over 1): over 1 locked, over 2 STILL open
  const over1Balls = Array.from({ length: 6 }, (_, i) =>
    makeBall({ seq: i + 1, over: 1, ballInOver: i + 1, overBall: `0.${i + 1}`, legalBallCount: i + 1 }),
  );
  const s6 = computeNextBattingState(row, over1Balls);
  assert.equal(isOverPredictionLocked(s6, 1, 1).locked, true);
  assert.equal(isOverPredictionLocked(s6, 1, 2).locked, false);
  assert.equal(s6.openPredictionOver, 2);

  // After 1st ball of over 2: over 2 locked
  const s7 = computeNextBattingState(row, [
    ...over1Balls,
    makeBall({ seq: 7, over: 2, ballInOver: 1, overBall: '1.1', legalBallCount: 7 }),
  ]);
  assert.equal(isOverPredictionLocked(s7, 1, 2).locked, true);
  assert.equal(isOverPredictionLocked(s7, 1, 3).locked, false);
});

test('password hashing and JWT verification work securely', () => {
  const hash = hashPassword('Secret123!');
  assert.equal(verifyPassword('Secret123!', hash), true);
  assert.equal(verifyPassword('WrongPass', hash), false);

  const token = signToken({ sub: 'u1', role: 'fan' }, 'test-secret', 60);
  const payload = verifyToken(token, 'test-secret');
  assert.equal(payload.sub, 'u1');
  assert.equal(payload.role, 'fan');
  assert.equal(verifyToken(token, 'wrong-secret'), null);
});

test('chat moderation blocks abuse/spam and allows normal fan banter', async () => {
  const ok = await moderateChatMessage('What a cover drive from Kohli! Go India!');
  assert.equal(ok.allowed, true);

  const profanity = await moderateChatMessage('You are a fucking idiot');
  assert.equal(profanity.allowed, false);

  const threat = await moderateChatMessage('go die already');
  assert.equal(threat.allowed, false);

  const spam = await moderateChatMessage('GOOOOOOOOOOOOOOOAL');
  assert.equal(spam.allowed, false);
});

test('grounded Q&A answers accurately from stored stats and refuses unsupported questions', () => {
  const row = makeMatchRow();
  const balls = [
    makeBall({ seq: 1, striker: 'Rohit Sharma', batterRuns: 4, totalRuns: 4, label: '4' }),
    makeBall({ seq: 2, striker: 'Rohit Sharma', overBall: '0.2', legalBallCount: 2, batterRuns: 6, totalRuns: 6, label: '6' }),
    makeBall({ seq: 3, striker: 'Rohit Sharma', overBall: '0.3', legalBallCount: 3, isWicket: true, wicketKind: 'caught', dismissedPlayer: 'Rohit Sharma', label: 'W' }),
  ];
  const state = computeNextBattingState(row, balls);
  const snap = buildStatsSnapshot(row, state, balls);

  const top = deterministicAnswer('Who is the top scorer?', snap);
  assert.equal(top.grounded, true);
  assert.match(top.answer, /Rohit Sharma/);
  assert.match(top.answer, /10 runs/);

  const wkts = deterministicAnswer('Who has the most wickets?', snap);
  assert.equal(wkts.grounded, true);
  assert.match(wkts.answer, /Mitchell Starc/);

  const weather = deterministicAnswer('What is the weather forecast today?', snap);
  assert.equal(weather.grounded, false);
  assert.equal(weather.refused, true);

  const future = deterministicAnswer('Who will win this match?', snap);
  assert.equal(future.grounded, false);
  assert.equal(future.refused, true);
});

test('RedisPubSub adapter fans out across 2 simulated server instances', async () => {
  const bus = new EventEmitter();
  const fakeCreateClient = () => ({
    on() {},
    async connect() {},
    async quit() {},
    async publish(channel, payload) {
      bus.emit(channel, payload);
    },
    async subscribe(channel, handler) {
      bus.on(channel, handler);
    },
    async unsubscribe(channel, handler) {
      bus.off(channel, handler);
    },
  });

  const instanceA = new RedisPubSub('redis://mock', fakeCreateClient);
  const instanceB = new RedisPubSub('redis://mock', fakeCreateClient);
  await instanceA.connect();
  await instanceB.connect();

  const receivedByB = [];
  await instanceB.subscribe('match:demo', (msg) => receivedByB.push(msg));
  await instanceA.publish('match:demo', { type: 'ball', seq: 42, label: '6' });

  assert.equal(receivedByB.length, 1);
  assert.equal(receivedByB[0].seq, 42);
  await instanceA.close();
  await instanceB.close();
});

test('computeWinProbability sums to 100% and reflects chase pressure', () => {
  const easy = computeWinProbability(
    { status: 'live', currentInnings: 2, battingTeam: 'Australia', bowlingTeam: 'India', runsNeeded: 6, ballsRemaining: 24, wickets: 2, maxOvers: 20, runRate: '9.00', legalBalls: 96 },
    'India',
    'Australia',
  );
  assert.equal(easy.teamAPct + easy.teamBPct, 100);
  assert.ok(easy.battingPct > 80);

  const hard = computeWinProbability(
    { status: 'live', currentInnings: 2, battingTeam: 'Australia', bowlingTeam: 'India', runsNeeded: 48, ballsRemaining: 12, wickets: 8, maxOvers: 20, runRate: '6.00', legalBalls: 108 },
    'India',
    'Australia',
  );
  assert.equal(hard.teamAPct + hard.teamBPct, 100);
  assert.ok(hard.battingPct < 15);
});

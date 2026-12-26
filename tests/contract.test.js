import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from '../server/node_modules/ws/index.js';
import { createServerApp } from '../server/src/index.js';

async function startTestServer() {
  const ctx = await createServerApp({
    dbPath: ':memory:',
    autoSim: false,
    seedDemo: true,
  });
  await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
  const { port } = ctx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;
  return { ...ctx, baseUrl, wsUrl, port };
}

async function reqJson(baseUrl, path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('Full HTTP + WebSocket contract suite', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  // 1. Health
  const health = await reqJson(srv.baseUrl, '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');

  // 2. Auth signup (role forced to fan even if admin passed)
  const signup = await reqJson(srv.baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: {
      email: 'virat.fan@example.com',
      password: 'Password123',
      name: 'Priya Verma',
      role: 'admin',
    },
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.data.token);
  assert.equal(signup.data.user.role, 'fan');
  const fanToken = signup.data.token;

  // Duplicate signup -> 409
  const dupSignup = await reqJson(srv.baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: { email: 'virat.fan@example.com', password: 'Password123', name: 'Dup' },
  });
  assert.equal(dupSignup.status, 409);

  // Admin login
  const adminLogin = await reqJson(srv.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@krikbuzz.live', password: 'Admin@1234' },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');
  const adminToken = adminLogin.data.token;

  // Bad login -> 401
  const badLogin = await reqJson(srv.baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@krikbuzz.live', password: 'wrong' },
  });
  assert.equal(badLogin.status, 401);

  // 3. Matches & Balls replay endpoint
  const matches = await reqJson(srv.baseUrl, '/api/matches');
  assert.equal(matches.status, 200);
  const demo = matches.data.matches.find((m) => m.id === 'demo');
  assert.ok(demo);
  const initialSeq = demo.scorecard.lastSeq;
  assert.ok(initialSeq >= 18);

  const ballsSince10 = await reqJson(srv.baseUrl, '/api/matches/demo/balls?since=10');
  assert.equal(ballsSince10.status, 200);
  assert.ok(ballsSince10.data.balls.length > 0);
  assert.equal(ballsSince10.data.balls[0].seq, 11);
  for (let i = 1; i < ballsSince10.data.balls.length; i++) {
    assert.ok(ballsSince10.data.balls[i].seq > ballsSince10.data.balls[i - 1].seq);
  }

  // 4. Simulate is admin only
  const simAnon = await reqJson(srv.baseUrl, '/api/matches/demo/simulate', { method: 'POST', body: {} });
  assert.equal(simAnon.status, 401);
  const simFan = await reqJson(srv.baseUrl, '/api/matches/demo/simulate', {
    method: 'POST',
    body: {},
    token: fanToken,
  });
  assert.equal(simFan.status, 403);

  // 5. Predictions: lock, no duplicate, scoring, leaderboard
  const openOver = demo.scorecard.openPredictionOver;
  const openInn = demo.scorecard.currentInnings;
  assert.ok(openOver >= 1);

  // Locked past over must fail
  const lockedPred = await reqJson(srv.baseUrl, '/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: 1, over: 1, bucket: '6-10' },
  });
  assert.equal(lockedPred.status, 409);

  // Invalid bucket -> 400
  const badBucket = await reqJson(srv.baseUrl, '/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: openInn, over: openOver, bucket: '99+' },
  });
  assert.equal(badBucket.status, 400);

  // Valid prediction -> 201
  const okPred = await reqJson(srv.baseUrl, '/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: openInn, over: openOver, bucket: '11+' },
  });
  assert.equal(okPred.status, 201);

  // Double prediction -> 409
  const dupPred = await reqJson(srv.baseUrl, '/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: openInn, over: openOver, bucket: '0-5' },
  });
  assert.equal(dupPred.status, 409);

  // Admin simulates 6 fours (=24 runs, bucket '11+') to finish openOver -> should score 10 points!
  const simOver = await reqJson(srv.baseUrl, '/api/matches/demo/simulate', {
    method: 'POST',
    token: adminToken,
    body: { count: 6, event: '4' },
  });
  assert.equal(simOver.status, 200);
  assert.equal(simOver.data.balls.length, 6);

  const board = await reqJson(srv.baseUrl, '/api/matches/demo/leaderboard');
  assert.equal(board.status, 200);
  assert.equal(board.data.leaderboard[0].name, 'Priya Verma');
  assert.equal(board.data.leaderboard[0].points, 10);
  assert.equal(board.data.leaderboard[0].exactHits, 1);

  // 6. Chat: moderation (422) and rate limit (5 per 10s -> 429)
  const abusive = await reqJson(srv.baseUrl, '/api/matches/demo/chat', {
    method: 'POST',
    token: fanToken,
    body: { text: 'shut up you fucking moron' },
  });
  assert.equal(abusive.status, 422);

  // Send 5 valid messages quickly
  for (let i = 1; i <= 5; i++) {
    const okChat = await reqJson(srv.baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      token: fanToken,
      body: { text: `Shot ${i}! What a match!` },
    });
    assert.equal(okChat.status, 201);
  }
  // 6th within 10s -> 429
  const rateLimited = await reqJson(srv.baseUrl, '/api/matches/demo/chat', {
    method: 'POST',
    token: fanToken,
    body: { text: 'Too fast message!' },
  });
  assert.equal(rateLimited.status, 429);

  // 7. Ask the Match (grounded answer + refusal)
  const askTop = await reqJson(srv.baseUrl, '/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'Who is the top scorer?' },
  });
  assert.equal(askTop.status, 200);
  assert.equal(askTop.data.grounded, true);
  assert.ok(askTop.data.answer.length > 10);

  const askRefuse = await reqJson(srv.baseUrl, '/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'What is the ticket price and weather forecast?' },
  });
  assert.equal(askRefuse.status, 200);
  assert.equal(askRefuse.data.grounded, false);
  assert.equal(askRefuse.data.refused, true);

  // 7b. Live Reactions & Poll voting (one vote per user)
  const reactOk = await reqJson(srv.baseUrl, '/api/matches/demo/reactions', {
    method: 'POST',
    token: fanToken,
    body: { emoji: '🔥' },
  });
  assert.equal(reactOk.status, 201);
  const reactBad = await reqJson(srv.baseUrl, '/api/matches/demo/reactions', {
    method: 'POST',
    body: { emoji: 'hack' },
  });
  assert.equal(reactBad.status, 400);

  const pollInit = await reqJson(srv.baseUrl, '/api/matches/demo/poll');
  assert.equal(pollInit.status, 200);
  assert.equal(pollInit.data.poll.totalVotes, 0);

  const voteOk = await reqJson(srv.baseUrl, '/api/matches/demo/poll/vote', {
    method: 'POST',
    token: fanToken,
    body: { optionId: 'team_a' },
  });
  assert.equal(voteOk.status, 201);
  assert.equal(voteOk.data.poll.totalVotes, 1);
  assert.equal(voteOk.data.poll.myVote, 'team_a');

  const voteDup = await reqJson(srv.baseUrl, '/api/matches/demo/poll/vote', {
    method: 'POST',
    token: fanToken,
    body: { optionId: 'team_b' },
  });
  assert.equal(voteDup.status, 409);

  // 8. WebSocket replay + live order test
  const replayFrom = initialSeq - 2;
  const ws = new WebSocket(`${srv.wsUrl}/ws?matchId=demo&since=${replayFrom}`);
  const receivedBalls = [];
  let replayDone = false;

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('WS replay timed out')), 4000);
    ws.on('message', async (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'ball') {
        receivedBalls.push(msg);
      }
      if (msg.type === 'replay_complete') {
        replayDone = true;
        // Trigger 1 live ball right after replay finishes
        await reqJson(srv.baseUrl, '/api/matches/demo/simulate', {
          method: 'POST',
          token: adminToken,
          body: { event: '6' },
        });
      }
      if (replayDone && receivedBalls.length >= initialSeq - replayFrom + 6 + 1) {
        clearTimeout(timeout);
        resolve();
      }
    });
    ws.on('error', reject);
  });

  ws.close();

  // Verify strict ascending seq with zero gaps and zero duplicates
  assert.equal(receivedBalls[0].seq, replayFrom + 1);
  for (let i = 1; i < receivedBalls.length; i++) {
    assert.equal(receivedBalls[i].seq, receivedBalls[i - 1].seq + 1);
  }
  assert.equal(receivedBalls[receivedBalls.length - 1].isReplay, false);
});

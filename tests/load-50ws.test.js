import assert from 'node:assert/strict';
import WebSocket from '../server/node_modules/ws/index.js';
import { createServerApp } from '../server/src/index.js';

const CLIENT_COUNT = 50;
const TEST_BALLS = 5;
const MAX_DELIVERY_MS = 1000;

async function main() {
  const srv = await createServerApp({
    dbPath: ':memory:',
    autoSim: false,
    seedDemo: true,
  });
  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  const { port } = srv.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'Admin@1234' }),
    });
    const { token: adminToken } = await loginRes.json();

    const matchRes = await fetch(`${baseUrl}/api/matches/demo`);
    const { lastSeq: startSeq } = await matchRes.json();

    console.log(`[load] Connecting ${CLIENT_COUNT} concurrent WebSocket clients (since=${startSeq})...`);
    const clients = [];
    const latenciesMs = [];

    await Promise.all(
      Array.from({ length: CLIENT_COUNT }, (_, idx) => {
        return new Promise((resolve, reject) => {
          const ws = new WebSocket(`${wsUrl}/ws?matchId=demo&since=${startSeq}`);
          const state = { id: idx, ws, received: new Map(), seqOrder: [], lastSeq: startSeq };
          ws.on('message', (raw) => {
            const msg = JSON.parse(String(raw));
            if (msg.type === 'ball') {
              const t = performance.now();
              state.received.set(msg.seq, t);
              state.seqOrder.push(msg.seq);
              state.lastSeq = Math.max(state.lastSeq, msg.seq);
            }
            if (msg.type === 'replay_complete') {
              resolve(state);
            }
          });
          ws.on('error', reject);
          clients.push(state);
        });
      }),
    );

    console.log(`[load] All ${CLIENT_COUNT} clients connected. Broadcasting ${TEST_BALLS} live balls...`);

    const sentAt = new Map();
    for (let i = 0; i < TEST_BALLS; i++) {
      const t0 = performance.now();
      const res = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ event: i % 2 === 0 ? '4' : '1' }),
      });
      const data = await res.json();
      const seq = data.balls[0].seq;
      sentAt.set(seq, t0);

      // Wait until ALL 50 clients receive this ball
      await new Promise((resolve, reject) => {
        const deadline = Date.now() + MAX_DELIVERY_MS + 1000;
        const timer = setInterval(() => {
          const done = clients.every((c) => c.received.has(seq));
          if (done) {
            clearInterval(timer);
            resolve();
          } else if (Date.now() > deadline) {
            clearInterval(timer);
            const missing = clients.filter((c) => !c.received.has(seq)).length;
            reject(new Error(`Ball seq=${seq} missing on ${missing} clients`));
          }
        }, 5);
      });

      for (const c of clients) {
        const dt = c.received.get(seq) - sentAt.get(seq);
        latenciesMs.push(dt);
        assert.ok(dt < MAX_DELIVERY_MS, `Client ${c.id} latency ${dt.toFixed(1)}ms exceeded 1000ms`);
      }
    }

    latenciesMs.sort((a, b) => a - b);
    const avg = latenciesMs.reduce((a, b) => a + b, 0) / latenciesMs.length;
    const p95 = latenciesMs[Math.floor(latenciesMs.length * 0.95)];
    const max = latenciesMs[latenciesMs.length - 1];

    console.log(
      `[load] Fan-out PASS: ${CLIENT_COUNT * TEST_BALLS}/${CLIENT_COUNT * TEST_BALLS} deliveries | avg=${avg.toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${max.toFixed(1)}ms`,
    );

    // Reconnect replay verification: drop 10 clients, emit 3 balls, reconnect with since=lastSeq
    const dropped = clients.slice(0, 10);
    const dropSeq = dropped[0].lastSeq;
    for (const c of dropped) c.ws.close();
    await new Promise((r) => setTimeout(r, 80));

    const missedSeqs = [];
    for (let i = 0; i < 3; i++) {
      const res = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ event: i === 2 ? 'W' : '6' }),
      });
      const data = await res.json();
      missedSeqs.push(data.balls[0].seq);
    }

    await Promise.all(
      dropped.map((c) => {
        return new Promise((resolve, reject) => {
          const replayed = [];
          const ws = new WebSocket(`${wsUrl}/ws?matchId=demo&since=${dropSeq}`);
          const timer = setTimeout(() => reject(new Error(`Reconnect timeout for client ${c.id}`)), 3000);
          ws.on('message', (raw) => {
            const msg = JSON.parse(String(raw));
            if (msg.type === 'ball') replayed.push(msg.seq);
            if (msg.type === 'replay_complete') {
              clearTimeout(timer);
              ws.close();
              assert.deepEqual(replayed, missedSeqs, `Client ${c.id} got wrong replay order`);
              resolve();
            }
          });
          ws.on('error', reject);
        });
      }),
    );

    console.log(`[load] Reconnect replay PASS: 10/10 clients received missed seqs [${missedSeqs.join(', ')}] in exact order.`);

    for (const c of clients.slice(10)) c.ws.close();
  } finally {
    await srv.close();
  }
}

main().catch((err) => {
  console.error('[load] FAILED:', err);
  process.exit(1);
});

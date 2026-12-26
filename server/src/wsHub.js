import { WebSocketServer } from 'ws';
import { rowToBall } from './db.js';
import { getMatchRow, getMatchCycleBalls } from './simulator.js';
import { computeNextBattingState } from './cricket.js';

export class WsHub {
  constructor({ server, db, pubsub, auth }) {
    this.db = db;
    this.pubsub = pubsub;
    this.auth = auth;
    this.rooms = new Map(); // matchId -> Set<client>
    this.subscribedMatches = new Set();
    this.unsubscribers = [];

    this.wss = new WebSocketServer({
      server,
      path: '/ws',
      maxPayload: 64 * 1024,
    });

    this.wss.on('connection', (ws, req) => this._handleConnection(ws, req));

    // Keep-alive ping every 25s
    this.heartbeat = setInterval(() => {
      for (const clients of this.rooms.values()) {
        for (const client of clients) {
          if (!client.isAlive) {
            client.ws.terminate();
            continue;
          }
          client.isAlive = false;
          try {
            client.ws.ping();
          } catch {
            // ignore
          }
        }
      }
    }, 25000);
    this.heartbeat.unref?.();
  }

  async ensureSubscribed(matchId) {
    if (this.subscribedMatches.has(matchId)) return;
    this.subscribedMatches.add(matchId);
    const unsub = await this.pubsub.subscribe(`match:${matchId}`, (event) => {
      this._broadcast(matchId, event);
    });
    this.unsubscribers.push(unsub);
  }

  _send(ws, payload) {
    if (ws.readyState === ws.OPEN) {
      try {
        ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
      } catch {
        // socket closing
      }
    }
  }

  _broadcast(matchId, event) {
    const clients = this.rooms.get(matchId);
    if (!clients || clients.size === 0) return;

    // Pre-serialize non-ball messages once for all clients (fast fan-out!)
    const serialized = JSON.stringify(event);
    const isBall = event.type === 'ball' && typeof event.seq === 'number';

    for (const client of clients) {
      if (client.ws.readyState !== client.ws.OPEN) continue;

      if (client.mode === 'replaying') {
        client.buffer.push(event);
        continue;
      }

      if (isBall) {
        // Strict deduplication & monotonicity guard
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
      }
      try {
        client.ws.send(serialized);
      } catch {
        // ignore closed sockets
      }
    }
  }

  async _handleConnection(ws, req) {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceRaw = url.searchParams.get('since');
    const hasSince = sinceRaw !== null && sinceRaw !== '';
    const parsedSince = hasSince ? Number.parseInt(sinceRaw, 10) : 0;
    const since = Number.isFinite(parsedSince) && parsedSince >= 0 ? parsedSince : 0;
    const token = url.searchParams.get('token');
    const user = token ? this.auth.resolveUserFromToken(token) : null;

    const matchRow = getMatchRow(this.db, matchId);
    if (!matchRow) {
      this._send(ws, { type: 'error', message: `Match "${matchId}" not found` });
      ws.close(1008, 'Match not found');
      return;
    }

    // Ensure pub/sub subscription BEFORE snapshotting DB so no ball slips through the gap
    await this.ensureSubscribed(matchId);

    const client = {
      ws,
      matchId,
      user,
      isAlive: true,
      mode: 'replaying',
      lastSentSeq: since,
      buffer: [],
    };

    if (!this.rooms.has(matchId)) {
      this.rooms.set(matchId, new Set());
    }
    this.rooms.get(matchId).add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      this._removeClient(client);
    });

    ws.on('error', () => {
      this._removeClient(client);
    });

    // Optional client-to-server ping/subscribe support
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg?.type === 'ping') {
          this._send(ws, { type: 'pong', ts: Date.now() });
        }
      } catch {
        // ignore invalid client frames
      }
    });

    // Race-free replay:
    // 1. Read every ball strictly after `since` in ascending `seq` order.
    const missedRows = this.db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
      .all(matchId, since);

    const cycleBalls = getMatchCycleBalls(this.db, matchRow);
    const state = computeNextBattingState(matchRow, cycleBalls);

    // Send initial scorecard snapshot so the UI renders instantly
    this._send(ws, {
      type: 'snapshot',
      matchId,
      since,
      scorecard: state.scorecard,
      viewers: this.rooms.get(matchId).size,
      replayingCount: missedRows.length,
    });

    // 2. Replay every missed ball in strict seq order BEFORE switching to live
    let replayedCount = 0;
    for (const row of missedRows) {
      if (ws.readyState !== ws.OPEN) break;
      const ball = rowToBall(row);
      if (ball.seq <= client.lastSentSeq) continue;
      client.lastSentSeq = ball.seq;
      replayedCount += 1;
      this._send(ws, {
        type: 'ball',
        ...ball,
        ball,
        isReplay: true,
      });
    }

    // 3. Flush any live events buffered during replay (deduplicated by lastSentSeq)
    const buffered = client.buffer;
    client.buffer = [];
    for (const event of buffered) {
      if (ws.readyState !== ws.OPEN) break;
      if (event.type === 'ball' && typeof event.seq === 'number') {
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
      }
      this._send(ws, event);
    }

    // 4. Switch to direct live fan-out
    client.mode = 'live';
    this._send(ws, {
      type: 'replay_complete',
      matchId,
      replayedCount,
      lastSeq: client.lastSentSeq,
    });

    // Update live viewer count (throttled lightly by direct send on join)
    this._broadcast(matchId, {
      type: 'viewers',
      matchId,
      count: this.rooms.get(matchId)?.size || 0,
    });
  }

  _removeClient(client) {
    const set = this.rooms.get(client.matchId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) {
      this.rooms.delete(client.matchId);
    } else {
      this._broadcast(client.matchId, {
        type: 'viewers',
        matchId: client.matchId,
        count: set.size,
      });
    }
  }

  getViewerCount(matchId) {
    return this.rooms.get(matchId)?.size || 0;
  }

  getTotalConnections() {
    let total = 0;
    for (const set of this.rooms.values()) {
      total += set.size;
    }
    return total;
  }

  async close() {
    clearInterval(this.heartbeat);
    for (const unsub of this.unsubscribers) {
      try {
        await unsub();
      } catch {
        // ignore
      }
    }
    await new Promise((resolve) => this.wss.close(() => resolve()));
  }
}

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { config, getAiProviderName } from './config.js';
import { openDatabase } from './db.js';
import { createAuthMiddleware, hashPassword } from './auth.js';
import { createPubSub } from './pubsub.js';
import { MatchSimulator, seedMatches } from './simulator.js';
import { WsHub } from './wsHub.js';
import { createApiRouter } from './routes.js';

function seedDefaultUsers(db) {
  const now = Date.now();
  const upsertUser = (email, name, password, role) => {
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (!existing) {
      db.prepare(
        'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(crypto.randomUUID(), email, name, hashPassword(password), role, now);
    }
  };
  upsertUser(config.adminEmail, config.adminName, config.adminPassword, 'admin');
  upsertUser(config.demoFanEmail, config.demoFanName, config.demoFanPassword, 'fan');
}

export async function createServerApp(options = {}) {
  const dbPath = options.dbPath ?? config.dbPath;
  const autoSim = options.autoSim ?? config.autoSim;
  const seedDemo = options.seedDemo ?? config.seedDemo;
  const simIntervalMs = options.simIntervalMs ?? config.simIntervalMs;
  const redisUrl = options.redisUrl ?? config.redisUrl;

  const db = openDatabase(dbPath);
  seedDefaultUsers(db);
  seedMatches(db);

  const pubsub = options.pubsub || (await createPubSub(redisUrl));
  const simulator = new MatchSimulator(db, pubsub);
  if (seedDemo) {
    await simulator.seedInitialBallsIfEmpty('demo', 19);
    await simulator.seedInitialBallsIfEmpty('mi-csk', 12);
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const auth = createAuthMiddleware(db);
  const wsHub = new WsHub({ server, db, pubsub, auth });

  app.use('/api', createApiRouter({ db, auth, simulator, pubsub, wsHub }));

  // Serve built React frontend if present
  const distPath = options.clientDistPath ?? config.clientDistPath;
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'Krikbuzz Live API',
        status: 'ok',
        message: 'Frontend build not found. Run `npm run build` or start the Vite dev server.',
      });
    });
  }

  if (autoSim) {
    simulator.startAutoSim('demo', simIntervalMs);
  }

  const close = async () => {
    simulator.stopAll();
    await wsHub.close();
    await pubsub.close();
    await new Promise((resolve) => server.close(() => resolve()));
    db.close();
  };

  return { app, server, db, pubsub, simulator, wsHub, close };
}

// Run directly when executed as entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  createServerApp()
    .then(({ server, pubsub }) => {
      server.listen(config.port, config.host, () => {
        console.log(
          `[krikbuzz-live] Server listening on http://localhost:${config.port} (instance=${config.instanceId}, pubsub=${pubsub.mode}, ai=${getAiProviderName()})`,
        );
      });

      const shutdown = () => {
        console.log('\n[krikbuzz-live] Shutting down...');
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[krikbuzz-live] Fatal startup error:', err);
      process.exit(1);
    });
}

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '..');
export const PROJECT_ROOT = path.resolve(SERVER_ROOT, '..');

export const config = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '0.0.0.0',
  dbPath: process.env.DB_PATH || path.join(SERVER_ROOT, 'data', 'krikbuzz.db'),
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-dev-secret-change-in-production-9f8e7d6c5b4a',
  jwtExpiresInSec: Number(process.env.JWT_EXPIRES_IN_SEC || 60 * 60 * 24 * 7),
  redisUrl: process.env.REDIS_URL || '',
  instanceId: process.env.INSTANCE_ID || `kbz-${process.pid}-${Math.random().toString(36).slice(2, 7)}`,
  simIntervalMs: Number(process.env.SIM_INTERVAL_MS || 2500),
  autoSim: process.env.AUTO_SIM !== 'false',
  seedDemo: process.env.SEED_DEMO !== 'false',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@1234',
  adminName: process.env.ADMIN_NAME || 'Match Referee',
  demoFanEmail: process.env.DEMO_FAN_EMAIL || 'fan@krikbuzz.live',
  demoFanPassword: process.env.DEMO_FAN_PASSWORD || 'Fan@1234',
  demoFanName: process.env.DEMO_FAN_NAME || 'Aarav Sharma',
  // Optional AI provider keys (auto-detected)
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
  openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
  openrouterModel: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free',
  clientDistPath: path.join(PROJECT_ROOT, 'client', 'dist'),
};

export function getAiProviderName() {
  if (config.geminiApiKey) return 'gemini';
  if (config.groqApiKey) return 'groq';
  if (config.openrouterApiKey) return 'openrouter';
  return 'grounded-local';
}

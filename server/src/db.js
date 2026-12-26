import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

export function openDatabase(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('fan', 'admin')) DEFAULT 'fan',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      short_title TEXT NOT NULL,
      venue TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'T20',
      max_overs INTEGER NOT NULL DEFAULT 20,
      team_a TEXT NOT NULL,
      team_b TEXT NOT NULL,
      team_a_short TEXT NOT NULL,
      team_b_short TEXT NOT NULL,
      team_a_color TEXT NOT NULL DEFAULT '#2563eb',
      team_b_color TEXT NOT NULL DEFAULT '#f59e0b',
      toss TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'live',
      current_cycle INTEGER NOT NULL DEFAULT 1,
      batting_first TEXT NOT NULL,
      roster_json TEXT NOT NULL,
      sim_paused INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      cycle INTEGER NOT NULL DEFAULT 1,
      innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
      over_num INTEGER NOT NULL,
      ball_in_over INTEGER NOT NULL,
      legal_ball_count INTEGER NOT NULL,
      batting_team TEXT NOT NULL,
      bowling_team TEXT NOT NULL,
      striker TEXT NOT NULL,
      non_striker TEXT NOT NULL,
      bowler TEXT NOT NULL,
      batter_runs INTEGER NOT NULL DEFAULT 0,
      extra_runs INTEGER NOT NULL DEFAULT 0,
      total_runs INTEGER NOT NULL DEFAULT 0,
      extra_type TEXT,
      is_legal INTEGER NOT NULL DEFAULT 1,
      is_wicket INTEGER NOT NULL DEFAULT 0,
      wicket_kind TEXT,
      dismissed_player TEXT,
      label TEXT NOT NULL,
      commentary TEXT,
      commentary_source TEXT,
      created_at INTEGER NOT NULL,
      UNIQUE(match_id, seq)
    );

    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
    CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings ON balls(match_id, cycle, innings, seq);

    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cycle INTEGER NOT NULL DEFAULT 1,
      innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
      over_num INTEGER NOT NULL,
      bucket TEXT NOT NULL CHECK(bucket IN ('0-5', '6-10', '11+')),
      actual_runs INTEGER,
      actual_bucket TEXT,
      points INTEGER,
      scored INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      UNIQUE(match_id, user_id, cycle, innings, over_num)
    );

    CREATE INDEX IF NOT EXISTS idx_predictions_match_lookup ON predictions(match_id, cycle, innings, over_num, scored);
    CREATE INDEX IF NOT EXISTS idx_predictions_user ON predictions(match_id, user_id);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL DEFAULT 'fan',
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages(match_id, id);

    CREATE TABLE IF NOT EXISTS innings_summaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      cycle INTEGER NOT NULL DEFAULT 1,
      innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
      batting_team TEXT NOT NULL,
      runs INTEGER NOT NULL,
      wickets INTEGER NOT NULL,
      overs_text TEXT NOT NULL,
      highlights_json TEXT NOT NULL,
      summary_text TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'grounded-local',
      created_at INTEGER NOT NULL,
      UNIQUE(match_id, cycle, innings)
    );

    CREATE TABLE IF NOT EXISTS poll_votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      poll_id TEXT NOT NULL,
      option_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(match_id, user_id, poll_id)
    );

    CREATE INDEX IF NOT EXISTS idx_poll_votes_lookup ON poll_votes(match_id, poll_id);
  `);

  return db;
}

export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function rowToBall(row) {
  if (!row) return null;
  return {
    seq: row.seq,
    matchId: row.match_id,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over_num,
    ballInOver: row.ball_in_over,
    overBall: `${row.over_num - 1}.${row.ball_in_over}`,
    legalBallCount: row.legal_ball_count,
    battingTeam: row.batting_team,
    bowlingTeam: row.bowling_team,
    striker: row.striker,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    batterRuns: row.batter_runs,
    extraRuns: row.extra_runs,
    runs: row.total_runs,
    totalRuns: row.total_runs,
    extraType: row.extra_type || null,
    isLegal: Boolean(row.is_legal),
    isWicket: Boolean(row.is_wicket),
    wicketKind: row.wicket_kind || null,
    dismissedPlayer: row.dismissed_player || null,
    label: row.label,
    commentary: row.commentary || '',
    commentarySource: row.commentary_source || 'pending',
    timestamp: row.created_at,
  };
}

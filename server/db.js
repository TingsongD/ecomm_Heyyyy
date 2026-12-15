import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT,
      interests TEXT NOT NULL DEFAULT '[]',
      energy INTEGER NOT NULL,
      energy_at INTEGER NOT NULL,
      gems INTEGER NOT NULL,
      last_claim TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS swipes (
      user_id TEXT NOT NULL, character_id TEXT NOT NULL, liked INTEGER NOT NULL,
      PRIMARY KEY (user_id, character_id)
    );
    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL, character_id TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 10,
      state TEXT NOT NULL DEFAULT '{}',
      ended INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      UNIQUE (user_id, character_id)
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id INTEGER NOT NULL,
      sender TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'text',
      text TEXT NOT NULL,
      meta TEXT NOT NULL DEFAULT '{}',
      seen INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rewards (
      user_id TEXT NOT NULL, character_id TEXT NOT NULL, level INTEGER NOT NULL,
      PRIMARY KEY (user_id, character_id)
    );
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS picture_log (user_id TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_log (user_id TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS ai_log_at ON ai_log (at);
    CREATE TABLE IF NOT EXISTS offer_codes (
      offer_id INTEGER NOT NULL, code TEXT NOT NULL, user_id TEXT, at INTEGER,
      PRIMARY KEY (offer_id, code)
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL, title TEXT NOT NULL, code TEXT NOT NULL, value TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
      trigger TEXT NOT NULL DEFAULT 'any', min_level INTEGER NOT NULL DEFAULT 0, max_grants INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS offer_grants (
      offer_id INTEGER NOT NULL, user_id TEXT NOT NULL, match_id INTEGER, at INTEGER NOT NULL,
      PRIMARY KEY (offer_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS messages_match ON messages (match_id, id);
  `);
  if (!db.prepare('PRAGMA table_info(offer_grants)').all().some((c) => c.name === 'character_id')) {
    db.exec(`ALTER TABLE offer_grants ADD COLUMN character_id TEXT;
      UPDATE offer_grants SET character_id = (SELECT character_id FROM matches WHERE matches.id = offer_grants.match_id);`);
  }
  if (!db.prepare('PRAGMA table_info(offer_grants)').all().some((c) => c.name === 'code')) {
    // The code this person was given (from the offer's pool, or its shared code), and when they copied it.
    db.exec('ALTER TABLE offer_grants ADD COLUMN code TEXT; ALTER TABLE offer_grants ADD COLUMN copied_at INTEGER;');
  }
  db.exec('CREATE INDEX IF NOT EXISTS offer_grants_monthly ON offer_grants (user_id, character_id, at)');
  return db;
}

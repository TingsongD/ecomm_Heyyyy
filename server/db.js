import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  // NORMAL is safe with WAL (a power cut can lose the last moment, never corrupt the file) and saves a disk sync per write.
  // secure_delete overwrites deleted rows, so "Delete my data" does not leave pictures behind in the file.
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA secure_delete = ON;
    PRAGMA cache_size = -16000;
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
    -- Replies on their way to someone. A restart picks them up again, so nobody is left on "Sent".
    CREATE TABLE IF NOT EXISTS pending_replies (
      match_id INTEGER PRIMARY KEY, messages TEXT NOT NULL, delta INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS messages_match ON messages (match_id, id);
    CREATE INDEX IF NOT EXISTS messages_unseen ON messages (match_id) WHERE seen = 0;
    CREATE INDEX IF NOT EXISTS messages_at ON messages (created_at);
    CREATE INDEX IF NOT EXISTS media_user ON media (user_id);
    CREATE INDEX IF NOT EXISTS picture_log_user ON picture_log (user_id);
    CREATE INDEX IF NOT EXISTS picture_log_at ON picture_log (at);
    CREATE INDEX IF NOT EXISTS ai_log_user ON ai_log (user_id);
    CREATE INDEX IF NOT EXISTS users_unnamed ON users (created_at) WHERE name IS NULL;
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
  transact(db, () => {
    const has = (table, column) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
    // A consent period begins afresh on every change. Old messages have no proven consent.
    if (!has('users', 'ai_ok')) db.exec('ALTER TABLE users ADD COLUMN ai_ok INTEGER NOT NULL DEFAULT 0');
    if (!has('users', 'ai_epoch')) {
      db.exec(`ALTER TABLE users ADD COLUMN ai_epoch INTEGER NOT NULL DEFAULT 0;
        UPDATE users SET ai_ok = 0;
        ALTER TABLE messages ADD COLUMN ai_epoch INTEGER;
        ALTER TABLE pending_replies ADD COLUMN ai_epoch INTEGER;`);
    }
    if (!has('users', 'terms_version')) db.exec(`
      ALTER TABLE users ADD COLUMN terms_version TEXT;
      ALTER TABLE users ADD COLUMN adult_confirmed_at INTEGER;
      ALTER TABLE users ADD COLUMN ai_provider TEXT;
      UPDATE users SET ai_ok=0, ai_epoch=ai_epoch+1;
    `);
    if (!has('pending_replies', 'paid')) db.exec('ALTER TABLE pending_replies ADD COLUMN paid INTEGER NOT NULL DEFAULT 0');
    if (!has('offer_grants', 'details')) db.exec('ALTER TABLE offer_grants ADD COLUMN details TEXT');
    if (!has('users', 'age_hold')) db.exec('ALTER TABLE users ADD COLUMN age_hold INTEGER NOT NULL DEFAULT 0');
    if (!has('offers', 'redeem_by')) db.exec('ALTER TABLE offers ADD COLUMN redeem_by TEXT');
    db.exec(`CREATE TABLE IF NOT EXISTS gift_networks (digest TEXT PRIMARY KEY, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS gift_network_time ON gift_networks(at);`);
    if (!has('offers', 'revision')) db.exec('ALTER TABLE offers ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');
    db.exec(`CREATE TABLE IF NOT EXISTS reserved_gifts (
        code TEXT PRIMARY KEY COLLATE NOCASE
      );
      CREATE TABLE IF NOT EXISTS date_followups (
        id INTEGER PRIMARY KEY, match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        messages TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS followups_match ON date_followups(match_id, id);
      CREATE TABLE IF NOT EXISTS send_receipts (
        match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, message_id INTEGER,
        PRIMARY KEY (match_id, request_id)
      );
      CREATE INDEX IF NOT EXISTS messages_consent ON messages (match_id, ai_epoch, id);
      CREATE INDEX IF NOT EXISTS grants_code ON offer_grants(code COLLATE NOCASE);
      CREATE INDEX IF NOT EXISTS pool_code ON offer_codes(code COLLATE NOCASE);`);
  });
  return db;
}

const statements = new WeakMap(); // db -> Map of SQL -> prepared statement

/** `q(sql)` for a database: each statement is prepared once and reused, instead of on every call. */
export function prepared(db) {
  if (!statements.has(db)) statements.set(db, new Map());
  const cache = statements.get(db);
  return (sql) => {
    let s = cache.get(sql);
    if (!s) cache.set(sql, s = db.prepare(sql));
    return s;
  };
}

const open = new WeakSet();

/** Runs `fn` as one change: all of it is saved or none of it, with one disk write. Nested calls join the outer one. */
export function transact(db, fn) {
  if (open.has(db)) return fn();
  db.exec('BEGIN IMMEDIATE');
  open.add(db);
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    open.delete(db);
  }
}

/**
 * Removes people who opened the site but never gave a name or liked anyone (visitors, crawlers, health checks)
 * once they are 30 days old. Returns how many went.
 */
export function pruneVisitors(db, now = Date.now()) {
  return Number(prepared(db)(`DELETE FROM users WHERE name IS NULL AND created_at < ?
    AND NOT EXISTS (SELECT 1 FROM matches WHERE matches.user_id = users.id)`).run(now - 30 * 86400000).changes);
}

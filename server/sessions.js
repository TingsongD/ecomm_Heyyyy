import crypto from 'node:crypto';
import { prepared, transact } from './db.js';

const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
const lifetime = 365 * 86400000;

// Old installations used the player's id as their only credential. Replace every
// reference atomically, including reports, assigned codes and mobile devices.
export function migrateSessions(db) {
  transact(db, () => {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='player_sessions'").get()) return;
    db.exec(`CREATE TABLE player_sessions (
      digest TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL, legacy INTEGER NOT NULL DEFAULT 0, confirming INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX sessions_user ON player_sessions(user_id);
    CREATE TEMP TABLE rekey (old TEXT PRIMARY KEY, fresh TEXT NOT NULL, digest TEXT NOT NULL);`);
    const add = db.prepare('INSERT INTO rekey VALUES (?, ?, ?)');
    for (const { id } of db.prepare('SELECT id FROM users').all()) add.run(id, crypto.randomUUID(), digest(id));
    for (const table of ['matches', 'swipes', 'rewards', 'media', 'picture_log', 'ai_log', 'offer_codes', 'offer_grants', 'push_tokens', 'reports']) {
      db.exec(`UPDATE ${table} SET user_id = rekey.fresh FROM rekey WHERE user_id = rekey.old`);
    }
    db.exec('UPDATE users SET id = rekey.fresh FROM rekey WHERE users.id = rekey.old');
    db.prepare('INSERT INTO player_sessions SELECT digest, fresh, ?, 1, 0 FROM rekey').run(Date.now() + lifetime);
    db.exec('DROP TABLE rekey');
  });
}

export function issueSession(db, id, confirming = 0) {
  const token = crypto.randomBytes(16).toString('hex');
  prepared(db)('INSERT INTO player_sessions (digest, user_id, expires_at, confirming) VALUES (?, ?, ?, ?)').run(digest(token), id, Date.now() + lifetime, confirming);
  return token;
}

export function sessionFor(db, token, refresh) {
  if (!token) return null;
  const q = prepared(db);
  const key = digest(token);
  const row = q('SELECT user_id, legacy, confirming, expires_at FROM player_sessions WHERE digest = ?').get(key);
  if (!row || row.expires_at <= Date.now()) return null;
  const id = row.user_id;
  if (row.legacy && refresh) {
    // Keep the old credential until the client has received and returned its replacement.
    return transact(db, () => {
      // Keep a bounded set of pending responses for concurrent tabs and lost replies.
      q(`DELETE FROM player_sessions WHERE rowid IN (
        SELECT rowid FROM player_sessions WHERE user_id = ? AND confirming = 1
        ORDER BY rowid DESC LIMIT -1 OFFSET 5)`).run(id);
      return { id, replacement: issueSession(db, id, 1) };
    });
  }
  if (row.confirming) transact(db, () => {
    q('DELETE FROM player_sessions WHERE user_id = ? AND legacy = 1').run(id);
    q('UPDATE player_sessions SET confirming = 0 WHERE digest = ?').run(key);
  });
  // Anonymous accounts have no password recovery. Renew active sessions before
  // expiry without extending the migration window for old credentials.
  if (refresh && !row.legacy && row.expires_at - Date.now() < lifetime / 2) {
    q('UPDATE player_sessions SET expires_at = ? WHERE digest = ?').run(Date.now() + lifetime, key);
    return { id, replacement: token };
  }
  return { id };
}

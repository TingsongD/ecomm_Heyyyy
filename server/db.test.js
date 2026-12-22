import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, prepared, pruneVisitors, transact } from './db.js';

const DAY = 86400000;
const addUser = (db, id, name, at) => db.prepare('INSERT INTO users (id, name, energy, energy_at, gems, created_at) VALUES (?, ?, 20, 0, 30, ?)').run(id, name, at);

test('visitors who never started are cleared after 30 days, and nobody else is', () => {
  const db = openDb(':memory:');
  const now = Date.now();
  addUser(db, 'old-visitor', null, now - 31 * DAY);
  addUser(db, 'new-visitor', null, now - 29 * DAY);
  addUser(db, 'old-player', 'Ada', now - 400 * DAY);
  addUser(db, 'unnamed-with-chat', null, now - 400 * DAY);
  db.prepare("INSERT INTO matches (user_id, character_id, created_at) VALUES ('unnamed-with-chat', 'juno', 0)").run();
  assert.equal(pruneVisitors(db, now), 1);
  assert.deepEqual(db.prepare('SELECT id FROM users ORDER BY id').all().map((u) => u.id), ['new-visitor', 'old-player', 'unnamed-with-chat']);
});

test('a change is saved whole or not at all, also when one change calls another', () => {
  const db = openDb(':memory:');
  assert.throws(() => transact(db, () => {
    addUser(db, 'a', 'Ada', 0);
    transact(db, () => addUser(db, 'b', 'Bea', 0));
    throw new Error('stop');
  }), /stop/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  assert.equal(transact(db, () => { addUser(db, 'a', 'Ada', 0); return 'done'; }), 'done');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
});

test('each statement is prepared once per database', () => {
  const db = openDb(':memory:');
  assert.equal(prepared(db)('SELECT 1'), prepared(db)('SELECT 1'));
  assert.notEqual(prepared(db)('SELECT 1'), prepared(openDb(':memory:'))('SELECT 1'));
});

test('the busy lookups use an index', () => {
  const db = openDb(':memory:');
  const plan = (sql) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((r) => r.detail).join(' | ');
  assert.match(plan("SELECT COUNT(*) FROM messages WHERE match_id = 1 AND seen = 0 AND sender != 'user'"), /messages_unseen/);
  assert.match(plan('SELECT * FROM messages WHERE match_id = 1 AND id < 9 ORDER BY id DESC LIMIT 5'), /messages_match/);
  assert.match(plan("SELECT COUNT(*) FROM ai_log WHERE user_id = 'a'"), /ai_log_user/);
  assert.match(plan("DELETE FROM media WHERE user_id = 'a'"), /media_user/);
});

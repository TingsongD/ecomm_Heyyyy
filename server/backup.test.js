import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from './db.js';
import { backupDatabase, restoreDatabase, supportsOnlineBackup, verifyDatabase } from './backup.js';

const skipOnlineBackup = !supportsOnlineBackup
  ? `node:sqlite backup() requires Node.js 22.16+ (22.x), 23.8+ (23.x), or a supported later line (current: ${process.version})`
  : false;

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-backup-test-'));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('WAL-safe backup captures committed uncheckpointed WAL writes including BLOBs with 0600 perms and clean temp cleanup', { skip: skipOnlineBackup }, () => withTempDir(async (dir) => {
  const srcPath = path.join(dir, 'wavelength.db');
  const backupDir = path.join(dir, 'backups');
  const backupPath = path.join(backupDir, 'snap-1.db');
  const db = openDb(srcPath);
  try {
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    // Disable auto-checkpoint so committed writes remain in the -wal file.
    db.exec('PRAGMA wal_autocheckpoint = 0');
    db.prepare('INSERT INTO users (id, name, energy, energy_at, gems, created_at) VALUES (?, ?, 20, 0, 30, 1)')
      .run('u-1', 'Ada');
    db.prepare('INSERT INTO media (id, user_id, mime, data, created_at) VALUES (?, ?, ?, ?, 1)')
      .run('m-1', 'u-1', 'image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const walSize = fs.statSync(`${srcPath}-wal`).size;
    assert.ok(walSize > 0, 'expected uncheckpointed data in -wal sidecar');

    const result = await backupDatabase(srcPath, backupPath);
    assert.equal(result.verified, true);
    assert.ok(result.bytes > 0);
    assert.equal(fs.statSync(backupPath).mode & 0o777, 0o600);
    assert.deepEqual(fs.readdirSync(backupDir), ['snap-1.db']);
    assert.equal(verifyDatabase(backupPath).ok, true);

    const check = openDb(backupPath);
    try {
      assert.equal(check.prepare('SELECT name FROM users WHERE id = ?').get('u-1').name, 'Ada');
      assert.deepEqual(
        Buffer.from(check.prepare('SELECT data FROM media WHERE id = ?').get('m-1').data),
        Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      );
    } finally {
      check.close();
    }
  } finally {
    db.close();
  }
}));

test('backupDatabase prevents overwriting source, symlink/hardlink aliases, dangling symlinks, and existing destinations', { skip: skipOnlineBackup }, () => withTempDir(async (dir) => {
  const srcPath = path.join(dir, 'wavelength.db');
  const symPath = path.join(dir, 'wavelength-sym.db');
  const hardPath = path.join(dir, 'wavelength-hard.db');
  const danglingPath = path.join(dir, 'dangling.db');
  const existingPath = path.join(dir, 'existing.db');
  const db = openDb(srcPath);
  db.close();

  fs.symlinkSync(srcPath, symPath);
  fs.linkSync(srcPath, hardPath);
  fs.symlinkSync(path.join(dir, 'missing-target.db'), danglingPath);
  fs.writeFileSync(existingPath, 'do-not-overwrite');

  await assert.rejects(() => backupDatabase(srcPath, srcPath), /must not match the source/i);
  await assert.rejects(() => backupDatabase(srcPath, symPath), /must not match the source/i);
  await assert.rejects(() => backupDatabase(srcPath, hardPath), /must not match the source/i);
  await assert.rejects(() => backupDatabase(srcPath, danglingPath), /already exists/i);
  await assert.rejects(() => backupDatabase(srcPath, existingPath), /already exists/i);
  assert.equal(fs.readFileSync(existingPath, 'utf8'), 'do-not-overwrite');
}));

test('concurrent backup calls to the same destination preserve atomic no-clobber and clean up temp files', { skip: skipOnlineBackup }, () => withTempDir(async (dir) => {
  const srcPath = path.join(dir, 'wavelength.db');
  const outDir = path.join(dir, 'out');
  const dstPath = path.join(outDir, 'race.db');
  const db = openDb(srcPath);
  db.prepare('INSERT INTO users (id, name, energy, energy_at, gems, created_at) VALUES (?, ?, 20, 0, 30, 1)')
    .run('u-race', 'Grace');
  db.close();

  const results = await Promise.allSettled([
    backupDatabase(srcPath, dstPath),
    backupDatabase(srcPath, dstPath),
  ]);
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].reason.message, /already exists/i);
  assert.deepEqual(fs.readdirSync(outDir), ['race.db']);
  assert.equal(verifyDatabase(dstPath).ok, true);
}));

test('restoreDatabase writes only to a new absent file and rejects existing files, aliases, or stale -wal/-shm/-journal sidecars', { skip: skipOnlineBackup }, () => withTempDir(async (dir) => {
  const srcPath = path.join(dir, 'wavelength.db');
  const backupPath = path.join(dir, 'snap.db');
  const hardBackup = path.join(dir, 'snap-hard.db');
  const restoredPath = path.join(dir, 'restored.db');
  const existingTarget = path.join(dir, 'live.db');
  const walTarget = path.join(dir, 'with-wal.db');
  const shmTarget = path.join(dir, 'with-shm.db');
  const journalTarget = path.join(dir, 'with-journal.db');

  const db = openDb(srcPath);
  db.prepare('INSERT INTO users (id, name, energy, energy_at, gems, created_at) VALUES (?, ?, 20, 0, 30, 1)')
    .run('u-2', 'Bea');
  db.close();

  await backupDatabase(srcPath, backupPath);
  fs.linkSync(backupPath, hardBackup);

  await assert.rejects(() => restoreDatabase(backupPath, backupPath), /must not match the backup/i);
  await assert.rejects(() => restoreDatabase(backupPath, hardBackup), /must not match the backup/i);

  fs.writeFileSync(existingTarget, 'live-data');
  await assert.rejects(() => restoreDatabase(backupPath, existingTarget), /already exists/i);
  assert.equal(fs.readFileSync(existingTarget, 'utf8'), 'live-data');

  fs.writeFileSync(`${walTarget}-wal`, 'stale-wal');
  await assert.rejects(() => restoreDatabase(backupPath, walTarget), /sidecar.*already exists/i);

  fs.writeFileSync(`${shmTarget}-shm`, 'stale-shm');
  await assert.rejects(() => restoreDatabase(backupPath, shmTarget), /sidecar.*already exists/i);

  fs.writeFileSync(`${journalTarget}-journal`, 'stale-journal');
  await assert.rejects(() => restoreDatabase(backupPath, journalTarget), /sidecar.*already exists/i);
  await assert.rejects(() => backupDatabase(srcPath, journalTarget), /sidecar.*already exists/i);

  const res = await restoreDatabase(backupPath, restoredPath);
  assert.equal(res.verified, true);
  assert.equal(fs.statSync(restoredPath).mode & 0o777, 0o600);
  const check = openDb(restoredPath);
  try {
    assert.equal(check.prepare('SELECT name FROM users WHERE id = ?').get('u-2').name, 'Bea');
  } finally {
    check.close();
  }
}));

test('verifyDatabase and restoreDatabase reject corrupted database files without leaving temp artifacts', () => withTempDir(async (dir) => {
  const corruptPath = path.join(dir, 'corrupt.db');
  const outDir = path.join(dir, 'out');
  const targetPath = path.join(outDir, 'out.db');
  fs.mkdirSync(outDir);
  fs.writeFileSync(corruptPath, 'not a valid sqlite database');

  assert.throws(() => verifyDatabase(corruptPath));
  await assert.rejects(() => restoreDatabase(corruptPath, targetPath));
  assert.deepEqual(fs.readdirSync(outDir), []);
}));

test('backupDatabase cleans up temp file when opening source database fails', { skip: skipOnlineBackup }, (t) => withTempDir(async (dir) => {
  const srcPath = path.join(dir, 'unreadable.db');
  const outDir = path.join(dir, 'out');
  const dstPath = path.join(outDir, 'snap.db');
  fs.mkdirSync(outDir);
  const db = openDb(srcPath);
  db.close();
  fs.chmodSync(srcPath, 0o000);
  try {
    let readable = false;
    try {
      fs.accessSync(srcPath, fs.constants.R_OK);
      readable = true;
    } catch {
      readable = false;
    }
    if (readable) {
      t.skip('chmod 000 does not prevent reading under this user/OS');
      return;
    }
    await assert.rejects(() => backupDatabase(srcPath, dstPath));
    assert.deepEqual(fs.readdirSync(outDir), []);
  } finally {
    fs.chmodSync(srcPath, 0o600);
  }
}));

test('backupDatabase surfaces temp cleanup failures with path and publication state without masking primary errors', { skip: skipOnlineBackup }, () => withTempDir(async (dir) => {
  const srcPath = path.join(dir, 'wavelength.db');
  const corruptPath = path.join(dir, 'corrupt.db');
  const dstOk = path.join(dir, 'out-ok.db');
  const dstFail = path.join(dir, 'out-fail.db');
  const db = openDb(srcPath);
  db.prepare('INSERT INTO users (id, name, energy, energy_at, gems, created_at) VALUES (?, ?, 20, 0, 30, 1)')
    .run('u-3', 'Clara');
  db.close();
  fs.writeFileSync(corruptPath, 'not sqlite');

  const failingUnlink = (p) => {
    if (/\.tmp-/.test(p) && !/-(?:wal|shm|journal)$/.test(p)) {
      const err = new Error('simulated unlink EACCES');
      err.code = 'EACCES';
      throw err;
    }
    return fs.unlinkSync(p);
  };

  // Case A: publication succeeded, but temp cleanup failed — must not silently report success.
  let errA;
  await assert.rejects(
    () => backupDatabase(srcPath, dstOk, { unlinkSync: failingUnlink }),
    (e) => { errA = e; return true; },
  );
  assert.equal(errA.published, true);
  assert.ok(errA.tempPath && fs.existsSync(errA.tempPath));
  assert.match(errA.message, /published=true/);
  assert.ok(errA.message.includes(errA.tempPath));
  assert.equal(verifyDatabase(dstOk).ok, true);
  fs.unlinkSync(errA.tempPath);

  // Case B: primary error + temp cleanup failure — primary error must not be masked.
  let errB;
  await assert.rejects(
    () => backupDatabase(corruptPath, dstFail, { unlinkSync: failingUnlink }),
    (e) => { errB = e; return true; },
  );
  assert.equal(errB.published, false);
  assert.ok(errB.tempPath && fs.existsSync(errB.tempPath));
  assert.match(errB.message, /published=false/);
  assert.ok(errB.message.includes(errB.tempPath));
  assert.equal(fs.existsSync(dstFail), false);
  fs.unlinkSync(errB.tempPath);
}));

test('backupDatabase surfaces published=true when post-link stat fails even if temp cleanup succeeds', { skip: skipOnlineBackup }, () => withTempDir(async (dir) => {
  const srcPath = path.join(dir, 'wavelength.db');
  const outDir = path.join(dir, 'out');
  const dstPath = path.join(outDir, 'post-link-stat.db');
  const db = openDb(srcPath);
  db.prepare('INSERT INTO users (id, name, energy, energy_at, gems, created_at) VALUES (?, ?, 20, 0, 30, 1)')
    .run('u-4', 'Dana');
  db.close();

  const failingStat = () => {
    const err = new Error('simulated stat EIO');
    err.code = 'EIO';
    throw err;
  };

  let caught;
  await assert.rejects(
    () => backupDatabase(srcPath, dstPath, { statSync: failingStat }),
    (e) => { caught = e; return true; },
  );
  assert.equal(caught.published, true);
  assert.match(caught.message, /published=true/);
  assert.match(caught.message, /simulated stat EIO/);
  assert.deepEqual(fs.readdirSync(outDir), ['post-link-stat.db']);
  assert.equal(verifyDatabase(dstPath).ok, true);
}));

test('verifyDatabase and restoreDatabase reject 0-byte and truncated files', () => withTempDir(async (dir) => {
  const emptyPath = path.join(dir, 'empty.db');
  const truncatedPath = path.join(dir, 'truncated.db');
  const outDir = path.join(dir, 'out');
  fs.mkdirSync(outDir);
  fs.writeFileSync(emptyPath, '');
  fs.writeFileSync(truncatedPath, 'SQLite format 3\0short');

  assert.throws(() => verifyDatabase(emptyPath), /empty or truncated/i);
  assert.throws(() => verifyDatabase(truncatedPath), /empty or truncated/i);
  await assert.rejects(() => restoreDatabase(emptyPath, path.join(outDir, 'from-empty.db')), /empty or truncated/i);
  await assert.rejects(() => restoreDatabase(truncatedPath, path.join(outDir, 'from-trunc.db')), /empty or truncated/i);
  assert.deepEqual(fs.readdirSync(outDir), []);
}));

test('backupDatabase rejects publishing to absent source sidecar pathnames including equivalent path spellings', { skip: skipOnlineBackup }, () => withTempDir(async (dir) => {
  const realDir = path.join(dir, 'real');
  const symDir = path.join(dir, 'sym');
  fs.mkdirSync(realDir);
  fs.symlinkSync(realDir, symDir);

  const srcPath = path.join(realDir, 'wavelength.db');
  const db = openDb(srcPath);
  db.close();
  // Ensure sidecars are absent so rejection is due to source-sidecar protection, not pre-existing files.
  for (const suffix of ['-wal', '-shm', '-journal']) {
    fs.rmSync(`${srcPath}${suffix}`, { force: true });
    assert.equal(fs.existsSync(`${srcPath}${suffix}`), false);
  }

  for (const suffix of ['-wal', '-shm', '-journal']) {
    await assert.rejects(() => backupDatabase(srcPath, `${srcPath}${suffix}`), /must not match the source/i);
    await assert.rejects(() => backupDatabase(srcPath, path.join(realDir, '.', `wavelength.db${suffix}`)), /must not match the source/i);
    await assert.rejects(() => backupDatabase(srcPath, path.join(symDir, `wavelength.db${suffix}`)), /must not match the source/i);
    assert.equal(fs.existsSync(`${srcPath}${suffix}`), false);
  }
}));

test('runbook atomic_move_no_clobber fails closed on dangling symlinks and symlink sources and completes same-filesystem swaps', () => withTempDir(async (dir) => {
  const dataDir = path.join(dir, 'data');
  const rbDir = path.join(dir, 'data', 'rollback-test');
  fs.mkdirSync(dataDir);
  fs.mkdirSync(rbDir, { mode: 0o700 });

  const dbPath = path.join(dataDir, 'wavelength.db');
  const restoredPath = path.join(dataDir, 'wavelength.restored.db');
  const db = openDb(dbPath);
  db.close();
  fs.copyFileSync(dbPath, restoredPath);
  fs.writeFileSync(`${dbPath}-wal`, 'mock-wal');

  const atomicMoveCode = `
    const fs = require("node:fs");
    const path = require("node:path");
    const [src, dst] = process.argv.slice(1);
    const s = fs.lstatSync(src);
    if (s.isSymbolicLink() || !s.isFile()) process.exit(1);
    const dDir = fs.statSync(path.dirname(dst));
    if (s.dev !== dDir.dev) process.exit(1);
    try { fs.lstatSync(dst); process.exit(1); } catch (e) { if (e.code !== "ENOENT") throw e; }
    fs.linkSync(src, dst);
    fs.unlinkSync(src);
  `;
  const runMove = (src, dst) => spawnSync(process.execPath, ['-e', atomicMoveCode, src, dst], { encoding: 'utf8' });

  const danglingDst = path.join(rbDir, 'dangling.db');
  fs.symlinkSync(path.join(dir, 'nowhere'), danglingDst);
  assert.notEqual(runMove(dbPath, danglingDst).status, 0);
  assert.equal(fs.existsSync(dbPath), true);

  const symSrc = path.join(dataDir, 'sym-src.db');
  fs.symlinkSync(dbPath, symSrc);
  assert.notEqual(runMove(symSrc, path.join(rbDir, 'sym-out.db')).status, 0);

  assert.equal(runMove(dbPath, path.join(rbDir, 'wavelength.db')).status, 0);
  assert.equal(runMove(`${dbPath}-wal`, path.join(rbDir, 'wavelength.db-wal')).status, 0);
  assert.equal(runMove(restoredPath, dbPath).status, 0);
  assert.equal(verifyDatabase(dbPath).ok, true);
  assert.equal(fs.existsSync(path.join(rbDir, 'wavelength.db-wal')), true);
}));

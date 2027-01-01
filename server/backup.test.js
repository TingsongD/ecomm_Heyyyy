import test from 'node:test';
import assert from 'node:assert/strict';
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

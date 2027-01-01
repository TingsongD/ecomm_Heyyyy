import fs from 'node:fs';
import path from 'node:path';
import * as sqlite from 'node:sqlite';

export const supportsOnlineBackup = typeof sqlite.backup === 'function';

function requireOnlineBackup() {
  if (!supportsOnlineBackup) {
    throw new Error(
      `SQLite online backup requires Node.js 22.16+ (in the 22.x line), 23.8+ (in the 23.x line), or a supported later line with node:sqlite backup() support; current runtime is ${process.version}.`,
    );
  }
  return sqlite.backup;
}

function assertFilePath(value, label) {
  if (typeof value !== 'string' || !value.trim() || value === ':memory:') {
    throw new Error(`${label} must be a non-empty file path.`);
  }
  return path.resolve(value);
}

function lstatOrNull(filePath) {
  try {
    return fs.lstatSync(filePath);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

function canonicalPath(filePath) {
  const resolved = path.resolve(filePath);
  if (fs.existsSync(resolved)) return fs.realpathSync(resolved);
  const dir = path.dirname(resolved);
  const base = path.basename(resolved);
  return fs.existsSync(dir) ? path.join(fs.realpathSync(dir), base) : resolved;
}

function assertRegularFile(filePath, label) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    throw new Error(`${label} does not exist: ${filePath}`);
  }
  if (!stat.isFile()) throw new Error(`${label} is not a regular file: ${filePath}`);
  return stat;
}

function assertNotSameFile(srcPath, dstPath, message) {
  const srcResolved = path.resolve(srcPath);
  const dstResolved = path.resolve(dstPath);
  const srcCanonical = canonicalPath(srcPath);
  const dstCanonical = canonicalPath(dstPath);
  for (const suffix of SIDECAR_SUFFIXES) {
    if (dstResolved === `${srcResolved}${suffix}` || dstCanonical === `${srcCanonical}${suffix}`) {
      throw new Error(message);
    }
  }
  // Detect hardlinks or symlink aliases when destination already exists.
  if (lstatOrNull(dstPath)) {
    try {
      const srcStat = fs.statSync(srcPath);
      const dstStat = fs.statSync(dstPath);
      if (srcStat.dev === dstStat.dev && srcStat.ino === dstStat.ino) {
        throw new Error(message);
      }
    } catch (err) {
      if (err.message === message) throw err;
      // Dangling symlink at dstPath will be caught by assertAbsentWithSidecars.
    }
  }
}

const SIDECAR_SUFFIXES = ['', '-wal', '-shm', '-journal'];

function assertAbsentWithSidecars(targetPath, label) {
  for (const suffix of SIDECAR_SUFFIXES) {
    const candidate = `${targetPath}${suffix}`;
    if (lstatOrNull(candidate) !== null) {
      throw new Error(`${label}${suffix ? ` sidecar (${suffix})` : ''} already exists: ${candidate}`);
    }
  }
}

function cleanupOwnedTemp(tmpPath, unlinkFn = fs.unlinkSync) {
  const failures = [];
  for (const suffix of SIDECAR_SUFFIXES) {
    const candidate = `${tmpPath}${suffix}`;
    try {
      unlinkFn(candidate);
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        failures.push({ path: candidate, error: err });
      }
    }
  }
  return failures;
}

const SQLITE_HEADER_MAGIC = Buffer.from('SQLite format 3\0', 'ascii');
const SQLITE_MIN_HEADER_BYTES = 100;

function assertSqliteHeader(filePath, stat) {
  if (stat.size < SQLITE_MIN_HEADER_BYTES) {
    throw new Error(`Database file is empty or truncated (${stat.size} bytes): ${filePath}`);
  }
  const header = Buffer.alloc(SQLITE_HEADER_MAGIC.length);
  const fd = fs.openSync(filePath, 'r');
  try {
    const bytesRead = fs.readSync(fd, header, 0, header.length, 0);
    if (bytesRead < header.length || !header.equals(SQLITE_HEADER_MAGIC)) {
      throw new Error(`Database file does not have a valid SQLite 3 header: ${filePath}`);
    }
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Verifies a SQLite database file read-only using PRAGMA integrity_check and PRAGMA foreign_key_check.
 * Throws if the file is missing, empty/truncated, non-SQLite, unreadable, corrupt, or has foreign-key violations.
 */
export function verifyDatabase(filePath) {
  const resolved = assertFilePath(filePath, 'Database path');
  const stat = assertRegularFile(resolved, 'Database file');
  assertSqliteHeader(resolved, stat);
  const db = new sqlite.DatabaseSync(resolved, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const integrity = db.prepare('PRAGMA integrity_check').all();
    const ok = integrity.length === 1 && integrity[0]?.integrity_check === 'ok';
    if (!ok) {
      const detail = integrity.map((r) => Object.values(r).join(': ')).join('; ');
      throw new Error(`SQLite integrity check failed: ${detail || 'unknown error'}`);
    }
    const fkErrors = db.prepare('PRAGMA foreign_key_check').all();
    if (fkErrors.length > 0) {
      throw new Error(`SQLite foreign_key_check failed with ${fkErrors.length} violation(s).`);
    }
    return { ok: true, path: resolved };
  } finally {
    db.close();
  }
}

async function copyViaOnlineBackup(
  sourcePath,
  destinationPath,
  label,
  { unlinkSync = fs.unlinkSync, statSync = fs.statSync } = {},
) {
  const onlineBackup = requireOnlineBackup();
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  const tmpPath = `${destinationPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  // Pre-create with 0o600 and O_EXCL so this operation owns tmpPath and it is never world-readable.
  // If openSync throws, we do not own tmpPath and must not delete anything.
  const fd = fs.openSync(tmpPath, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_RDWR, 0o600);
  let published = false;
  let primaryError = null;
  let size = 0;
  try {
    fs.closeSync(fd);
    let src = null;
    try {
      src = new sqlite.DatabaseSync(sourcePath, { readOnly: true });
      src.exec('PRAGMA busy_timeout = 5000');
      await onlineBackup(src, tmpPath);
    } finally {
      if (src) src.close();
    }

    verifyDatabase(tmpPath);
    fs.chmodSync(tmpPath, 0o600);
    assertAbsentWithSidecars(destinationPath, label);
    // Atomic no-clobber publish: linkSync fails with EEXIST if destination appeared concurrently.
    try {
      fs.linkSync(tmpPath, destinationPath);
      published = true;
    } catch (err) {
      if (err.code === 'EEXIST') {
        throw new Error(`${label} already exists: ${destinationPath}`);
      }
      throw err;
    }
    size = statSync(destinationPath).size;
  } catch (err) {
    primaryError = err;
  } finally {
    const cleanupFailures = cleanupOwnedTemp(tmpPath, unlinkSync);
    if (cleanupFailures.length > 0) {
      const paths = cleanupFailures.map((f) => f.path).join(', ');
      const detail = cleanupFailures.map((f) => `${f.path}: ${f.error.message}`).join('; ');
      if (primaryError) {
        primaryError.published = published;
        primaryError.tempPath = tmpPath;
        primaryError.cleanupErrors = cleanupFailures;
        primaryError.message = `${primaryError.message} (Cleanup failed for temporary file(s) [${paths}], published=${published}: ${detail})`;
      } else {
        const cleanupErr = new Error(
          `Published to ${destinationPath}, but failed to remove temporary file(s) [${paths}] (published=${published}): ${detail}. Remove the leftover temporary file(s) manually.`,
        );
        cleanupErr.published = published;
        cleanupErr.tempPath = tmpPath;
        cleanupErr.cleanupErrors = cleanupFailures;
        primaryError = cleanupErr;
      }
    } else if (primaryError && published) {
      primaryError.published = true;
      primaryError.message = `${primaryError.message} (published=true, destination=${destinationPath})`;
    }
  }
  if (primaryError) throw primaryError;
  return size;
}

/**
 * Creates a WAL-safe, consistent SQLite backup at a new absent destination path and verifies its integrity.
 * Refuses to overwrite the source, hardlink/symlink aliases, or any existing destination file/sidecar.
 */
export async function backupDatabase(sourcePath, destinationPath, options) {
  const src = assertFilePath(sourcePath, 'Source path');
  const dst = assertFilePath(destinationPath, 'Destination path');
  assertRegularFile(src, 'Source database');
  assertNotSameFile(src, dst, 'Destination path must not match the source database.');
  assertAbsentWithSidecars(dst, 'Destination');
  const bytes = await copyViaOnlineBackup(src, dst, 'Destination', options);
  return { source: src, destination: dst, bytes, verified: true };
}

/**
 * Restores a verified SQLite backup to a new absent target file.
 * Does not support forced in-place overwrite; operators must stop the service and swap files safely.
 */
export async function restoreDatabase(backupPath, targetPath, options) {
  const src = assertFilePath(backupPath, 'Backup path');
  const dst = assertFilePath(targetPath, 'Target path');
  assertRegularFile(src, 'Backup database');
  assertNotSameFile(src, dst, 'Target path must not match the backup database.');
  assertAbsentWithSidecars(dst, 'Restore target');
  verifyDatabase(src);
  const bytes = await copyViaOnlineBackup(src, dst, 'Restore target', options);
  return { backup: src, target: dst, bytes, verified: true };
}

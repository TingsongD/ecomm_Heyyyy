# SQLite Backup and Restore Runbook

Wavelength stores all application state and media BLOBs in a single SQLite database (`DATA_DIR/wavelength.db`, WAL mode).

## Runtime & Execution Environment
- The backup and restore utility uses `node:sqlite`'s online `backup()` API, which requires **Node.js 22.16+ (in the 22.x line), 23.8+ (in the 23.x line), or a supported later line**. While `package.json` allows Node `>=22.13` for the main server, running `backup` or `restore` on Node `22.13`–`22.15` or `23.0`–`23.7` fails with an explicit unsupported-runtime error; `verify` works on any Node `>=22.13`.
- **Where to run commands:** Run `node scripts/db-backup.mjs ...` from `/app` inside the runtime container (as user `node`, where `/app/scripts/db-backup.mjs` and `/app/server/backup.js` are packaged and `/data` is mounted) or from the repository root on a host with a compatible Node.js runtime and direct filesystem access to `DATA_DIR` and the backup directory.

## Deployment Responsibilities (Out of Scope for This Repo)
This repository provides opt-in local backup, verification, and restore-to-new-file tooling only. The following remain deployment and operator responsibilities:
- **Scheduling** (e.g., cron, systemd timer, or cloud job running the backup command on a defined RPO cadence)
- **Off-host encrypted storage** (uploading verified snapshots to encrypted object storage with access controls)
- **Retention & lifecycle policy** (rotation, expiration, and deletion compliance)
- **Production restore drill** (periodically rehearsing a full restore and verifying application startup in an isolated environment)

## Opt-In Backup (WAL-Safe)
Run the backup utility against the live or stopped database. It uses SQLite's online backup API (`node:sqlite` `backup()`), writes to a `0600` temporary file, verifies `PRAGMA integrity_check` and `PRAGMA foreign_key_check`, and publishes atomically without clobbering (`link` + unlink temp). It refuses to overwrite the source, hardlink/symlink aliases, or any existing destination file or SQLite sidecar (`-wal`, `-shm`, `-journal`).

**Directory trust, permissions & durability limitations:**
- Destination and data directories must be trusted and exclusively controlled by the operator/service during backup creation, restore, and file swaps. Checking that `<file>`, `<file>-wal`, `<file>-shm`, and `<file>-journal` are absent cannot atomically reserve all four names on POSIX filesystems; this tooling does not protect against concurrent untrusted writers in shared directories.
- Mode `0600` (`chmod`) enforces POSIX owner-only permissions on Unix/Linux/macOS; it does **not** provide Windows ACL protection.
- **Power-loss durability & off-host copies:** This utility does not `fsync` parent directories after `link`/`unlink`, so an abrupt power loss immediately after publication could leave directory entries unpersisted depending on the filesystem. Local snapshots on the same host or volume do not protect against host/disk failure; durable off-host encrypted copies remain a deployment responsibility.
- **Temporary-file cleanup & post-publish failures:** If removing a `.tmp-*` file fails, or if a post-publish step (such as `stat`) fails after `link`, the command exits non-zero and reports `published=true|false` (plus any leftover `.tmp-*` path without masking a primary error). If `published=true`, the destination file is valid and verified—only remove any reported leftover `.tmp-*` file(s); if `published=false`, remove any reported `.tmp-*` file(s) and retry after resolving the underlying error.
- **Read-only WAL directory without `-shm`:** Opening a WAL-mode database read-only (`backup` or `verify`) when a `-wal` file exists without `-shm` requires write permission on the database directory so SQLite can create `-shm`; in a read-only (`0500`) directory, SQLite fails with `SQLITE_CANTOPEN` (`unable to open database file`). Single-file backup snapshots created by this utility have no `-wal`/`-shm` sidecars and can be verified from read-only directories.

```bash
node scripts/db-backup.mjs backup /data/wavelength.db /backups/wavelength-$(date -u +%Y%m%dT%H%M%SZ).db
```

To verify an existing snapshot at any time:

```bash
node scripts/db-backup.mjs verify /backups/wavelength-20261231T000000Z.db
```

## Safe Restore Procedure (No Forced In-Place Overwrite)
`restore` only writes to a **new, absent file** (with no existing `-wal`, `-shm`, or `-journal` sidecars). Never overwrite a live SQLite database in place while the server is running. Keep the service stopped throughout Steps 1–5; never start the server if any probe fails, if any original DB/sidecar remains, or if the installed file fails verification.

**Swap guarantees & limitations:**
- **Same-filesystem atomic no-clobber:** The `atomic_move_no_clobber` helper below uses `fs.linkSync` + `fs.unlinkSync` after verifying `src` and the destination directory are on the same filesystem (`dev` match). Unlike `mv -n`, `linkSync` atomically fails with `EEXIST` if the destination exists (including a dangling symlink) and never falls back to a non-atomic cross-mount copy+delete.
- **Cross-mount paths:** `$ROLLBACK_DIR` and `$FAILED_DIR` are placed under `/data` (same mount as `/data/wavelength.db`). Cross-mount moves are rejected; copy the preserved bundle off-mount only after the swap completes.
- **Symlinks:** `atomic_move_no_clobber` fails closed if either source or destination is a symlink (including dangling symlinks). Resolve unexpected symlinks manually before retrying.
- **Interruption / partial failure:** Moving multiple files (DB + `-wal`/`-shm`/`-journal`) is not a single multi-file POSIX transaction. If the script stops or is interrupted mid-swap, **do not start the server**: inspect `/data` and `$ROLLBACK_DIR`, reconcile any remaining original files, and re-verify before starting.

1. **Stop the Wavelength server and positively verify quiescence** using a deployment-specific, verified stop and open-handle procedure for your supervisor, UID, and PID/mount namespace (e.g., `systemd`, Docker/Compose, Kubernetes, or host-level process/handle inspection). **Do not proceed by default:** if service shutdown and zero open handles on `/data/wavelength.db` and its `-wal`, `-shm`, and `-journal` sidecars cannot be positively established, abort the restore.
2. **Take a separate verified pre-restore snapshot** and **restore the chosen backup to a new absent file** (if `/data/wavelength.db` is already missing or corrupt and the pre-restore `backup` command fails, skip only the pre-restore snapshot—still preserve any remaining original files/sidecars into `$ROLLBACK_DIR` in Step 3 and restore from a separately verified backup):
   ```bash
   set -euo pipefail
   TS=$(date -u +%Y%m%dT%H%M%SZ)
   node scripts/db-backup.mjs backup /data/wavelength.db "/backups/pre-restore-${TS}.db"
   node scripts/db-backup.mjs restore /backups/wavelength-YYYYMMDDTHHMMSSZ.db "/data/wavelength.restored-${TS}.db"
   ```
3. **Preserve the original database and all extant SQLite sidecars (`-wal`, `-shm`, `-journal`) together** in a new, unique, protected same-filesystem rollback directory, and **install the restored file** using atomic no-clobber `link`+`unlink`:
   ```bash
   set -euo pipefail
   ROLLBACK_DIR="/data/rollback-${TS}"
   mkdir -m 0700 "$ROLLBACK_DIR"

   atomic_move_no_clobber() {
     node -e '
       const fs = require("node:fs");
       const path = require("node:path");
       const [src, dst] = process.argv.slice(1);
       const s = fs.lstatSync(src);
       if (s.isSymbolicLink() || !s.isFile()) { console.error("Refusing non-regular/symlink source:", src); process.exit(1); }
       const dDir = fs.statSync(path.dirname(dst));
       if (s.dev !== dDir.dev) { console.error("Cross-filesystem move refused:", src, "->", dst); process.exit(1); }
       try { fs.lstatSync(dst); console.error("Refusing to clobber existing destination:", dst); process.exit(1); }
       catch (e) { if (e.code !== "ENOENT") throw e; }
       fs.linkSync(src, dst);
       fs.unlinkSync(src);
     ' "$1" "$2"
   }

   for suffix in "" "-wal" "-shm" "-journal"; do
     if [ -e "/data/wavelength.db${suffix}" ] || [ -L "/data/wavelength.db${suffix}" ]; then
       atomic_move_no_clobber "/data/wavelength.db${suffix}" "${ROLLBACK_DIR}/wavelength.db${suffix}"
     fi
   done

   # Abort if any original DB or sidecar remains before installing the restored file.
   for suffix in "" "-wal" "-shm" "-journal"; do
     [ ! -e "/data/wavelength.db${suffix}" ] && [ ! -L "/data/wavelength.db${suffix}" ] \
       || { echo "Original file or sidecar still present: /data/wavelength.db${suffix}" >&2; exit 1; }
   done

   atomic_move_no_clobber "/data/wavelength.restored-${TS}.db" /data/wavelength.db
   [ -f /data/wavelength.db ] && [ ! -L /data/wavelength.db ] || { echo "Restored DB not installed at /data/wavelength.db" >&2; exit 1; }
   node scripts/db-backup.mjs verify /data/wavelength.db
   ```
4. **Check ownership/permissions** (the container runs as `node:node`, and backups/restores are created with mode `0600`) and **start the server**.
5. **Verify health** (uses `node`, which is present in `node:24-slim` without requiring `curl`):
   ```bash
   node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then(async (r) => { const b = await r.json(); if (!r.ok || r.headers.get('x-wavelength-service') !== 'api-v1' || b.ok !== true) process.exit(1); console.log(b); }).catch(() => process.exit(1))"
   ```

## Stopped-Service Rollback
If the restored database does not behave as expected:
1. **Stop the Wavelength server and positively verify quiescence** using your deployment-specific verified stop and open-handle procedure (abort if quiescence cannot be positively established).
2. **Preserve the failed restored DB and all extant sidecars (`-wal`, `-shm`, `-journal`)** on the same filesystem, then **restore from the separate verified pre-restore snapshot** (`/backups/pre-restore-${TS}.db`) using atomic no-clobber `link`+`unlink`:
   ```bash
   set -euo pipefail
   # Set TS to the timestamp from Restore Step 2 (the verified pre-restore snapshot).
   TS="YYYYMMDDTHHMMSSZ"
   PRE_RESTORE="/backups/pre-restore-${TS}.db"
   [ -f "$PRE_RESTORE" ] || { echo "Missing pre-restore snapshot: $PRE_RESTORE" >&2; exit 1; }

   RB_TS=$(date -u +%Y%m%dT%H%M%SZ)
   FAILED_DIR="/data/failed-restore-${RB_TS}"
   mkdir -m 0700 "$FAILED_DIR"

   node scripts/db-backup.mjs restore "$PRE_RESTORE" "/data/wavelength.rollback-${RB_TS}.db"

   atomic_move_no_clobber() {
     node -e '
       const fs = require("node:fs");
       const path = require("node:path");
       const [src, dst] = process.argv.slice(1);
       const s = fs.lstatSync(src);
       if (s.isSymbolicLink() || !s.isFile()) { console.error("Refusing non-regular/symlink source:", src); process.exit(1); }
       const dDir = fs.statSync(path.dirname(dst));
       if (s.dev !== dDir.dev) { console.error("Cross-filesystem move refused:", src, "->", dst); process.exit(1); }
       try { fs.lstatSync(dst); console.error("Refusing to clobber existing destination:", dst); process.exit(1); }
       catch (e) { if (e.code !== "ENOENT") throw e; }
       fs.linkSync(src, dst);
       fs.unlinkSync(src);
     ' "$1" "$2"
   }

   for suffix in "" "-wal" "-shm" "-journal"; do
     if [ -e "/data/wavelength.db${suffix}" ] || [ -L "/data/wavelength.db${suffix}" ]; then
       atomic_move_no_clobber "/data/wavelength.db${suffix}" "${FAILED_DIR}/wavelength.db${suffix}"
     fi
   done

   for suffix in "" "-wal" "-shm" "-journal"; do
     [ ! -e "/data/wavelength.db${suffix}" ] && [ ! -L "/data/wavelength.db${suffix}" ] \
       || { echo "Failed restore file or sidecar still present: /data/wavelength.db${suffix}" >&2; exit 1; }
   done

   atomic_move_no_clobber "/data/wavelength.rollback-${RB_TS}.db" /data/wavelength.db
   [ -f /data/wavelength.db ] && [ ! -L /data/wavelength.db ] || { echo "Rollback DB not installed at /data/wavelength.db" >&2; exit 1; }
   node scripts/db-backup.mjs verify /data/wavelength.db
   ```
3. Verify ownership/permissions and **start the server** only after the script succeeds. (The preserved original bundle in `/data/rollback-${TS}` remains intact as a second fallback.)

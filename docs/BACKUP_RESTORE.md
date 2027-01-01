# SQLite Backup and Restore Runbook

Wavelength stores all application state and media BLOBs in a single SQLite database (`DATA_DIR/wavelength.db`, WAL mode).

## Runtime Requirement
- The backup and restore utility uses `node:sqlite`'s online `backup()` API, which requires **Node.js 22.16+ (in the 22.x line), 23.8+ (in the 23.x line), or a supported later line**. While `package.json` allows Node `>=22.13` for the main server, running `backup` or `restore` on Node `22.13`–`22.15` or `23.0`–`23.7` fails with an explicit unsupported-runtime error; `verify` works on any Node `>=22.13`.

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
- **Temporary-file cleanup failures:** If removing a `.tmp-*` file fails, the command exits non-zero and reports both the exact temporary path and `published=true|false` (without masking any primary error). Inspect the reported state: if `published=true`, the destination file is valid and verified, and you only need to remove the leftover `.tmp-*` file (and any `.tmp-*-{wal,shm,journal}` sidecars); if `published=false`, remove the leftover `.tmp-*` file and retry after resolving the underlying error.

```bash
node scripts/db-backup.mjs backup /data/wavelength.db /backups/wavelength-$(date -u +%Y%m%dT%H%M%SZ).db
```

To verify an existing snapshot at any time:

```bash
node scripts/db-backup.mjs verify /backups/wavelength-20261231T000000Z.db
```

## Safe Restore Procedure (No Forced In-Place Overwrite)
`restore` only writes to a **new, absent file** (with no existing `-wal`, `-shm`, or `-journal` sidecars). Never overwrite a live SQLite database in place while the server is running. Keep the service stopped throughout Steps 1–5; never start the server if any original DB/sidecar remains or if the restored file was not verified in place.

1. **Stop the Wavelength server** and confirm no process holds `/data/wavelength.db` (or its `-wal`, `-shm`, or `-journal` sidecars) open.
2. **Take a separate verified pre-restore snapshot** and **restore the chosen backup to a new absent file**:
   ```bash
   set -euo pipefail
   TS=$(date -u +%Y%m%dT%H%M%SZ)
   node scripts/db-backup.mjs backup /data/wavelength.db "/backups/pre-restore-${TS}.db"
   node scripts/db-backup.mjs restore /backups/wavelength-YYYYMMDDTHHMMSSZ.db "/data/wavelength.restored-${TS}.db"
   ```
3. **Preserve the original database and all extant SQLite sidecars (`-wal`, `-shm`, `-journal`) together** in a new, unique, protected rollback directory, and **install the restored file** with explicit post-`mv` verification (because `mv -n` can silently skip if a destination exists):
   ```bash
   set -euo pipefail
   ROLLBACK_DIR="/backups/rollback-${TS}"
   mkdir -m 0700 "$ROLLBACK_DIR"

   move_verified() {
     local src="$1" dst="$2"
     [ ! -e "$dst" ] || { echo "Refusing to clobber existing destination: $dst" >&2; exit 1; }
     mv -n "$src" "$dst"
     [ ! -e "$src" ] && [ -e "$dst" ] || { echo "Move failed or skipped: $src -> $dst" >&2; exit 1; }
   }

   for suffix in "" "-wal" "-shm" "-journal"; do
     if [ -e "/data/wavelength.db${suffix}" ] || [ -L "/data/wavelength.db${suffix}" ]; then
       move_verified "/data/wavelength.db${suffix}" "${ROLLBACK_DIR}/wavelength.db${suffix}"
     fi
   done

   # Abort if any original DB or sidecar remains before installing the restored file.
   for suffix in "" "-wal" "-shm" "-journal"; do
     [ ! -e "/data/wavelength.db${suffix}" ] && [ ! -L "/data/wavelength.db${suffix}" ] \
       || { echo "Original file or sidecar still present: /data/wavelength.db${suffix}" >&2; exit 1; }
   done

   move_verified "/data/wavelength.restored-${TS}.db" /data/wavelength.db
   [ -f /data/wavelength.db ] || { echo "Restored DB not installed at /data/wavelength.db" >&2; exit 1; }
   node scripts/db-backup.mjs verify /data/wavelength.db
   ```
4. **Check ownership/permissions** (the container runs as `node:node`, and backups/restores are created with mode `0600`) and **start the server**.
5. **Verify health:** `curl -sf http://127.0.0.1:3000/healthz` returns `{"ok":true}` with `X-Wavelength-Service: api-v1`.

## Stopped-Service Rollback
If the restored database does not behave as expected:
1. **Stop the Wavelength server** and confirm no process holds `/data/wavelength.db` (or any sidecar) open.
2. **Preserve the failed restored DB and all extant sidecars (`-wal`, `-shm`, `-journal`)**, then **restore from the separate verified pre-restore snapshot** (`/backups/pre-restore-${TS}.db`) with `set -euo pipefail` and post-`mv` verification:
   ```bash
   set -euo pipefail
   RB_TS=$(date -u +%Y%m%dT%H%M%SZ)
   FAILED_DIR="/backups/failed-restore-${RB_TS}"
   mkdir -m 0700 "$FAILED_DIR"

   node scripts/db-backup.mjs restore "/backups/pre-restore-${TS}.db" "/data/wavelength.rollback-${RB_TS}.db"

   move_verified() {
     local src="$1" dst="$2"
     [ ! -e "$dst" ] || { echo "Refusing to clobber existing destination: $dst" >&2; exit 1; }
     mv -n "$src" "$dst"
     [ ! -e "$src" ] && [ -e "$dst" ] || { echo "Move failed or skipped: $src -> $dst" >&2; exit 1; }
   }

   for suffix in "" "-wal" "-shm" "-journal"; do
     if [ -e "/data/wavelength.db${suffix}" ] || [ -L "/data/wavelength.db${suffix}" ]; then
       move_verified "/data/wavelength.db${suffix}" "${FAILED_DIR}/wavelength.db${suffix}"
     fi
   done

   for suffix in "" "-wal" "-shm" "-journal"; do
     [ ! -e "/data/wavelength.db${suffix}" ] && [ ! -L "/data/wavelength.db${suffix}" ] \
       || { echo "Failed restore file or sidecar still present: /data/wavelength.db${suffix}" >&2; exit 1; }
   done

   move_verified "/data/wavelength.rollback-${RB_TS}.db" /data/wavelength.db
   [ -f /data/wavelength.db ] || { echo "Rollback DB not installed at /data/wavelength.db" >&2; exit 1; }
   node scripts/db-backup.mjs verify /data/wavelength.db
   ```
3. Verify ownership/permissions and **start the server** only after the script succeeds. (The preserved original bundle in `/backups/rollback-${TS}` remains intact as a second fallback.)

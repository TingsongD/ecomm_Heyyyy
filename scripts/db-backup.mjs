#!/usr/bin/env node
import { backupDatabase, restoreDatabase, verifyDatabase } from '../server/backup.js';

const [command, arg1, arg2, extra] = process.argv.slice(2);

function usage() {
  console.error([
    'Usage:',
    '  node scripts/db-backup.mjs backup <source-db> <new-backup-file>',
    '  node scripts/db-backup.mjs verify <db-file>',
    '  node scripts/db-backup.mjs restore <backup-file> <new-target-file>',
  ].join('\n'));
  process.exit(1);
}

if (extra !== undefined) usage();

try {
  if (command === 'backup' && arg1 && arg2) {
    const result = await backupDatabase(arg1, arg2);
    console.log(JSON.stringify(result));
  } else if (command === 'verify' && arg1 && !arg2) {
    const result = verifyDatabase(arg1);
    console.log(JSON.stringify(result));
  } else if (command === 'restore' && arg1 && arg2) {
    const result = await restoreDatabase(arg1, arg2);
    console.log(JSON.stringify(result));
  } else {
    usage();
  }
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}

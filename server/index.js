import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
const port = Number(process.env.PORT || 3000);

const db = openDb(path.join(dataDir, 'wavelength.db'));
const app = createApp(db, { staticDir: path.join(root, 'dist') });
const server = app.listen(port, () => console.log(`Wavelength listening on http://localhost:${port}`));

// One reply going wrong must not end everyone's chats. It is logged, and the server carries on.
process.on('unhandledRejection', (e) => console.error('Unhandled failure:', e));

// Hosts stop the old copy on every deploy. Open requests finish, and replies on their way are picked up by the next start.
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  app.close();
  const done = () => { db.close(); process.exit(0); };
  server.close(done);
  server.closeIdleConnections();
  setTimeout(done, 5000).unref();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

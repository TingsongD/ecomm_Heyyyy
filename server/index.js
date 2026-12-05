import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
const port = Number(process.env.PORT || 3000);

const app = createApp(openDb(path.join(dataDir, 'wavelength.db')), { staticDir: path.join(root, 'dist') });
app.listen(port, () => console.log(`Wavelength listening on http://localhost:${port}`));

// Rebuilds server/classics/video-messages/index.json from the per-character files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'classics');
const DIR = path.join(ROOT, 'video-messages');
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'characters', 'index.json'), 'utf8'));
const chars = [];
for (const c of idx.characters) {
  const f = path.join(DIR, `${c.id}.json`);
  if (!fs.existsSync(f)) continue;
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  chars.push({ id: c.id, file: `${c.id}.json`, name: c.name, gender: c.gender,
    seconds: Object.fromEntries(d.messages.map((m) => [m.stage, m.estSeconds])) });
}
const index = {
  generated: new Date().toISOString().slice(0, 10),
  about: 'One short video message per relationship stage for each classic character. Each line fits its stage but not any moment, so it can be sent at any time once the relationship reaches that stage.',
  stages: [
    { stage: 'friend', stageIndex: 1, appLevel: 1, appLevelName: 'Acquainted' },
    { stage: 'good_friend', stageIndex: 2, appLevel: 2, appLevelName: 'Friends' },
    { stage: 'dating', stageIndex: 3, appLevel: 3, appLevelName: 'Close' },
    { stage: 'deep_in_love', stageIndex: 4, appLevel: 4, appLevelName: 'Inseparable' },
  ],
  trigger: 'Send a stage message once the match reaches its appLevel (server/characters.js LEVELS). Strangers (level 0) get none.',
  limits: { words: '10-26', maxSeconds: 11, estSeconds: 'ceil(words / 2.5 + 0.5)' },
  count: { characters: chars.length, messages: chars.length * 4 },
  characters: chars,
};
fs.writeFileSync(path.join(DIR, 'index.json'), JSON.stringify(index, null, 1) + '\n');
console.log(`index: ${chars.length} characters, ${chars.length * 4} messages`);

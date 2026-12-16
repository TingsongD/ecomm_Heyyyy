import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkLibrary, STAGES } from '../scripts/validate-video-messages.mjs';
import { CHARACTERS, LEVELS } from './characters.js';
import { CLASSICS } from './classics/index.js';

test('every classic character has one video message per stage, and every line passes the checks', () => {
  const r = checkLibrary();
  assert.deepEqual(r.errors, []);
  assert.equal(r.messages, r.characters * STAGES.length);
  assert.ok(r.characters >= 200);
});

test('the stages unlock at real app levels, from Acquainted to Inseparable', () => {
  const names = STAGES.map((s) => LEVELS[s.appLevel]?.name);
  assert.deepEqual(names, ['Acquainted', 'Friends', 'Close', 'Inseparable']);
});

test('the library covers exactly the classic characters the app loads', () => {
  const index = JSON.parse(fs.readFileSync(new URL('./classics/video-messages/index.json', import.meta.url), 'utf8'));
  const appIds = new Set(CHARACTERS.map((c) => c.id));
  for (const c of index.characters) assert.ok(appIds.has(c.id), `${c.id} is not a loaded character`);
  assert.equal(index.characters.length, CLASSICS.CHARACTERS.length);
  for (const c of CLASSICS.CHARACTERS) assert.equal(CLASSICS.VIDEO_MESSAGES[c.id]?.length, STAGES.length, `${c.id} has no stage messages`);
});

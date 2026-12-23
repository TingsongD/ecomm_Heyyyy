// 200 characters from public-domain classics, one JSON file each in ./characters.
// Each file is split into the same shapes the built-in characters use, and
// characters.js, more.js, lines.js and ai.js merge them in. SCHEMA.md describes
// the files; `node scripts/validate-classics.mjs` checks them.
import fs from 'node:fs';

const dir = new URL('./characters/', import.meta.url);

/** Interests the classics use on top of the original list. */
export const EXTRA_INTERESTS = [
  'poetry', 'dancing', 'horses', 'theatre', 'art', 'history', 'philosophy', 'letters',
  'fashion', 'mystery', 'adventure', 'romance', 'gardens', 'fencing', 'tea', 'science',
];

const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.json') && f !== 'index.json')
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')));

const vmDir = new URL('./video-messages/', import.meta.url);
let videoMessages = null;
const loadVideoMessages = () => (fs.existsSync(vmDir)
  ? Object.fromEntries(fs.readdirSync(vmDir).filter((f) => f.endsWith('.json') && f !== 'index.json').sort()
    .map((f) => { const d = JSON.parse(fs.readFileSync(new URL(f, vmDir), 'utf8')); return [d.characterId, d.messages]; }))
  : {});

export const CLASSICS = {
  /** Stage video messages ({ stage, appLevel, script, scene, estSeconds }) by character id; see VIDEO_MESSAGES.md. Read from disk on first use. */
  get VIDEO_MESSAGES() { return videoMessages ||= loadVideoMessages(); },
  // `app` holds exactly the CHARACTERS fields; callName is what the app calls them ("Lady Macbeth", not "Lady").
  CHARACTERS: files.map((c) => ({ id: c.id, ...c.app, callName: c.sheet.callName })),
  MORE: Object.fromEntries(files.map((c) => [c.id, c.more])),
  EXTRA: Object.fromEntries(files.map((c) => [c.id, c.extra])),
  LEVELED: Object.fromEntries(files.map((c) => [c.id, c.leveled])),
  APPEARANCE: Object.fromEntries(files.map((c) => [c.id, c.media.appearance])),
  VOICES: Object.fromEntries(files.map((c) => [c.id, c.media.voice])),
  TTS_INSTRUCTIONS: Object.fromEntries(files.map((c) => [c.id, c.media.ttsInstructions])),
  PORTRAIT_SCENES: Object.fromEntries(files.map((c) => [c.id, c.media.portraitScenes])),
  /** The deep character sheet (source, personality, speech, boundaries...), for prompts and tools. */
  SHEETS: Object.fromEntries(files.map((c) => [c.id, c.sheet])),
};

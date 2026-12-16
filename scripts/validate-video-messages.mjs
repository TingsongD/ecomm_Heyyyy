// Checks the stage-based video message library in server/classics/video-messages.
// Usage: node scripts/validate-video-messages.mjs [--only id1,id2] [--partial]
// Without --partial, every classic character must have a file and index.json must match.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'classics');
export const DIR = path.join(ROOT, 'video-messages');
export const CHAR_DIR = path.join(ROOT, 'characters');

// The four stages unlock at the app's relationship levels (server/characters.js LEVELS).
export const STAGES = [
  { stage: 'friend', stageIndex: 1, appLevel: 1 },
  { stage: 'good_friend', stageIndex: 2, appLevel: 2 },
  { stage: 'dating', stageIndex: 3, appLevel: 3 },
  { stage: 'deep_in_love', stageIndex: 4, appLevel: 4 },
];
export const LIMITS = { minWords: 10, maxWords: 26, maxSeconds: 11, maxScene: 240 };
export const wordCount = (s) => s.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
export const estSeconds = (s) => Math.ceil(wordCount(s) / 2.5 + 0.5);

// Things that tie a line to a moment, an earlier chat, the user, or explicit content.
export const BANNED = [
  [/\b(this|tomorrow|yesterday) (morning|afternoon|evening)\b|\btonight\b|\btoday\b|\bgood (morning|night|evening|afternoon)\b|\bgoodnight\b|\bnoon\b|\bmidnight\b/i, 'time of day'],
  [/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend)\b/i, 'day of week'],
  [/\b(january|february|march|april|june|july|august|september|october|november|december)\b/i, 'month'],
  [/\b(spring|summer|autumn|winter|christmas|easter|new year|birthday|holiday)\b/i, 'season or occasion'],
  [/\b(you said|you told me|you mentioned|you wrote|your (last )?(message|letter|note)|last time|our (last )?(talk|chat|conversation)|as i said|earlier|like we discussed|you promised)\b/i, 'refers to an earlier chat'],
  [/\b(how was|how did|did you (get|finish|enjoy|go|see|make|eat|sleep)|have you (finished|eaten|slept))\b/i, 'asks about something the user may not have done'],
  [/\{|\}|\buser\b|\[name\]/i, 'placeholder or user name'],
  [/\b(sex|sexy|naked|nude|undress|lingerie|bedroom|in bed|breast|thigh|lust|aroused)\b/i, 'explicit content'],
];

export function checkLibrary({ only = null, partial = false, dir = DIR, charDir = CHAR_DIR } = {}) {
  partial = partial || !!only;
  const errors = [];
  const err = (id, m) => errors.push(`${id}: ${m}`);
  const idx = JSON.parse(fs.readFileSync(path.join(charDir, 'index.json'), 'utf8'));
  const known = new Map(idx.characters.map((c) => [c.id, c]));
  const ids = only || (partial
    ? fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => f.slice(0, -5))
    : [...known.keys()]);
  const scripts = new Map();
  let messages = 0;
  for (const id of ids) {
    if (!known.has(id)) { err(id, 'not in characters/index.json'); continue; }
    const file = path.join(dir, `${id}.json`);
    if (!fs.existsSync(file)) { err(id, 'missing file'); continue; }
    let d;
    try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { err(id, `bad JSON: ${e.message}`); continue; }
    if (d.characterId !== id) err(id, 'characterId does not match file name');
    if (d.name !== known.get(id).name) err(id, `name "${d.name}" differs from index "${known.get(id).name}"`);
    if (!Array.isArray(d.messages) || d.messages.length !== STAGES.length) { err(id, `needs exactly ${STAGES.length} messages`); continue; }
    STAGES.forEach((st, i) => {
      const m = d.messages[i];
      const tag = `${id}.${st.stage}`;
      if (m.stage !== st.stage) return err(tag, `message ${i} has stage "${m.stage}", expected "${st.stage}"`);
      if (m.id !== tag) err(tag, `id should be "${tag}"`);
      if (m.characterId !== id) err(tag, 'characterId mismatch');
      if (m.stageIndex !== st.stageIndex || m.appLevel !== st.appLevel) err(tag, 'stageIndex/appLevel mismatch');
      if (typeof m.script !== 'string' || !m.script.trim()) return err(tag, 'empty script');
      const w = wordCount(m.script);
      if (w < LIMITS.minWords || w > LIMITS.maxWords) err(tag, `script has ${w} words (allowed ${LIMITS.minWords}-${LIMITS.maxWords})`);
      if (m.estSeconds !== estSeconds(m.script)) err(tag, `estSeconds ${m.estSeconds}, expected ${estSeconds(m.script)}`);
      if (m.estSeconds > LIMITS.maxSeconds) err(tag, `too long: ${m.estSeconds}s`);
      if (/[—–]|--/.test(m.script)) err(tag, 'script uses a dash; use commas or full stops for clean TTS');
      if (/[*_#<>()]/.test(m.script)) err(tag, 'script has markup or a stage direction');
      for (const [re, why] of BANNED) if (re.test(m.script)) err(tag, `${why}: "${m.script.match(re)[0]}"`);
      if (typeof m.scene !== 'string' || m.scene.trim().length < 30) err(tag, 'scene missing or too short');
      else if (m.scene.length > LIMITS.maxScene) err(tag, `scene is ${m.scene.length} chars (max ${LIMITS.maxScene})`);
      else if (/\b(naked|nude|undress|bed|bath|lingerie)\b/i.test(m.scene)) err(tag, 'scene is not tasteful/safe');
      const key = m.script.toLowerCase().replace(/[^a-z ]/g, '').trim();
      if (scripts.has(key)) err(tag, `duplicate of ${scripts.get(key)}`); else scripts.set(key, tag);
      messages++;
    });
  }
  if (!partial) {
    const ip = path.join(dir, 'index.json');
    if (!fs.existsSync(ip)) err('index.json', 'missing');
    else {
      const vi = JSON.parse(fs.readFileSync(ip, 'utf8'));
      if (vi.count?.characters !== known.size) err('index.json', 'character count mismatch');
      if (vi.count?.messages !== known.size * STAGES.length) err('index.json', 'message count mismatch');
      const listed = new Set((vi.characters || []).map((c) => c.id));
      for (const id of known.keys()) if (!listed.has(id)) err('index.json', `missing ${id}`);
    }
  }
  return { characters: ids.length, messages, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--only');
  const only = i >= 0 ? args[i + 1].split(',').map((s) => s.trim()).filter(Boolean) : null;
  const r = checkLibrary({ only, partial: args.includes('--partial') });
  console.log(`${r.characters} characters checked, ${r.messages} messages, ${r.errors.length} problems`);
  for (const e of r.errors) console.log('  - ' + e);
  process.exit(r.errors.length ? 1 : 0);
}

// Validates character files against SCHEMA.md.
// Usage: node scripts/validate-classics.mjs <file.json ...>   (or no args: every file in server/classics/characters except index.json)
import fs from 'node:fs';
import path from 'node:path';

const BASE = ['music', 'coffee', 'night walks', 'ceramics', 'climbing', 'cooking', 'plants', 'hiking', 'birds', 'games', 'sci-fi', 'ramen', 'baking', 'stars', 'travel', 'sea', 'books', 'dogs'];
const EXT = ['poetry', 'dancing', 'horses', 'theatre', 'art', 'history', 'philosophy', 'letters', 'fashion', 'mystery', 'adventure', 'romance', 'gardens', 'fencing', 'tea', 'science'];
const ENUM = {
  style: ['short', 'curls', 'long', 'spiky', 'bun'],
  face: ['round', 'oval', 'long', 'square', 'heart'],
  eyes: ['dot', 'wide', 'smile', 'narrow', 'lash'],
  brow: ['arch', 'flat', 'tilt'],
  mouth: ['soft', 'grin', 'open', 'smirk'],
  motif: ['waves', 'rings', 'leaves', 'pixels', 'sun', 'sea'],
  extra: ['beard', 'glasses', 'headphones', 'earrings', 'cap'],
};
const SCENES = ['studio', 'pottery', 'bog', 'lighthouse', 'stars', 'sea', 'vinyl', 'summit', 'meadow', 'desk', 'oven', 'harbor'];
const VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse', 'marin', 'cedar'];
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

export function validate(c, file = '') {
  const errs = [];
  const err = (m) => errs.push(m);
  const str = (v, p, min = 1, max = 2000) => {
    if (typeof v !== 'string' || !v.trim()) return err(`${p}: missing text`);
    if (v.length < min) err(`${p}: too short (${v.length} < ${min})`);
    if (v.length > max) err(`${p}: too long (${v.length} > ${max})`);
    if (EMOJI.test(v)) err(`${p}: contains an emoji`);
    if (/\*[^*]+\*/.test(v)) err(`${p}: contains *stage directions*`);
  };
  const arr = (v, p, min, max = min) => {
    if (!Array.isArray(v)) { err(`${p}: not an array`); return []; }
    if (v.length < min || v.length > max) err(`${p}: has ${v.length}, needs ${min === max ? min : `${min}-${max}`}`);
    return v;
  };
  const choices = (cs, p, n, lo, hi) => arr(cs, p, n).forEach((ch, i) => {
    str(ch?.text, `${p}[${i}].text`, 3, 140); str(ch?.reply, `${p}[${i}].reply`, 10, 400);
    if (!Number.isInteger(ch?.delta) || ch.delta < lo || ch.delta > hi) err(`${p}[${i}].delta must be an integer ${lo}..${hi}`);
  });
  const scenes = (s, p, n, lo) => arr(s, p, n).forEach((sc, i) => { str(sc?.text, `${p}[${i}].text`, 60, 600); choices(sc?.choices, `${p}[${i}].choices`, 2, lo, 5); });

  const a = c.app || {};
  if (!/^[a-z][a-z0-9_]*$/.test(c.id || '')) err('id must be snake_case');
  if (file && path.basename(file, '.json') !== c.id) err(`file name must be ${c.id}.json`);
  if (a.id !== c.id) err('app.id must equal id');
  str(a.name, 'app.name', 2, 60);
  if (!Number.isInteger(a.age) || a.age < 18) err('app.age must be an integer >= 18');
  str(a.role, 'app.role', 6, 60); str(a.tagline, 'app.tagline', 50, 160); str(a.bio, 'app.bio', 160, 460);
  const ints = arr(a.interests, 'app.interests', 3, 5);
  ints.forEach((i) => { if (![...BASE, ...EXT].includes(i)) err(`app.interests: unknown "${i}"`); });
  if (ints.filter((i) => BASE.includes(i)).length < 2) err('app.interests: needs at least 2 from the base list');
  const l = a.look || {};
  for (const k of ['style', 'face', 'eyes', 'brow', 'mouth', 'motif']) if (!ENUM[k].includes(l[k])) err(`app.look.${k}: "${l[k]}" not in ${ENUM[k].join('|')}`);
  if (l.extra !== undefined && !ENUM.extra.includes(l.extra)) err(`app.look.extra: "${l.extra}" not allowed`);
  for (const k of ['bg', 'skin', 'hair', 'top']) if (!/^#[0-9a-fA-F]{6}$/.test(l[k] || '')) err(`app.look.${k}: needs #rrggbb`);
  str(a.opener, 'app.opener', 30, 260); if (a.opener && !a.opener.includes('?')) err('app.opener: should ask a question');
  arr(a.about, 'app.about', 2).forEach((x, i) => str(x, `app.about[${i}]`, 30, 220));
  arr(a.topics, 'app.topics', 4).forEach((t, i) => {
    arr(t?.keys, `app.topics[${i}].keys`, 5, 9).forEach((k) => { if (typeof k !== 'string' || k !== k.toLowerCase()) err(`app.topics[${i}].keys: "${k}" must be lower case`); });
    str(t?.line, `app.topics[${i}].line`, 40, 260);
  });
  arr(a.defaults, 'app.defaults', 4).forEach((x, i) => str(x, `app.defaults[${i}]`, 15, 200));
  arr(a.questions, 'app.questions', 3).forEach((x, i) => { str(x, `app.questions[${i}]`, 15, 180); if (x && !x.includes('?')) err(`app.questions[${i}]: needs a ?`); });
  arr(a.prompts, 'app.prompts', 2).forEach((p, i) => { str(p?.q, `app.prompts[${i}].q`, 40, 300); choices(p?.choices, `app.prompts[${i}].choices`, 3, -4, 5); });
  if (!SCENES.includes(a.postcard?.scene)) err('app.postcard.scene: not a known scene'); str(a.postcard?.caption, 'app.postcard.caption', 20, 160);
  str(a.date?.title, 'app.date.title', 5, 60); scenes(a.date?.scenes, 'app.date.scenes', 3, 1);

  const m = c.more || {};
  str(m.afterDate, 'more.afterDate', 30, 260); str(m.afterSecond, 'more.afterSecond', 30, 260);
  if (!SCENES.includes(m.keepsake?.scene)) err('more.keepsake.scene: not a known scene'); str(m.keepsake?.caption, 'more.keepsake.caption', 20, 180);
  str(m.date?.title, 'more.date.title', 5, 60); scenes(m.date?.scenes, 'more.date.scenes', 2, 3);
  if (m.date?.title && m.date.title === a.date?.title) err('more.date.title must differ from app.date.title');

  const x = c.extra || {};
  arr(x.keys, 'extra.keys', 4).forEach((ks, i) => arr(ks, `extra.keys[${i}]`, 3, 9).forEach((k) => { if (typeof k !== 'string' || k !== k.toLowerCase()) err(`extra.keys[${i}]: "${k}" must be lower case`); }));
  const tn = [3, 2, 2, 2];
  arr(x.topics, 'extra.topics', 4).forEach((ls, i) => arr(ls, `extra.topics[${i}]`, tn[i]).forEach((s, j) => str(s, `extra.topics[${i}][${j}]`, 30, 260)));
  arr(x.asked, 'extra.asked', 5).forEach((s, i) => str(s, `extra.asked[${i}]`, 20, 220));
  arr(x.more, 'extra.more', 8).forEach((s, i) => str(s, `extra.more[${i}]`, 15, 200));

  const ln = [6, 4, 4, 4, 4];
  arr(c.leveled, 'leveled', 5).forEach((ls, i) => arr(ls, `leveled[${i}]`, ln[i]).forEach((s, j) => str(s, `leveled[${i}][${j}]`, 15, 220)));

  const md = c.media || {};
  str(md.appearance, 'media.appearance', 40, 260);
  arr(md.portraitScenes, 'media.portraitScenes', 2).forEach((s, i) => str(s, `media.portraitScenes[${i}]`, 20, 200));
  if (!VOICES.includes(md.voice)) err(`media.voice: "${md.voice}" not in ${VOICES.join('|')}`);
  str(md.ttsInstructions, 'media.ttsInstructions', 40, 400);

  const s = c.sheet || {};
  for (const k of ['callName', 'pronouns', 'ageNote', 'background', 'roleInStory', 'storyArc', 'chosenMoment', 'spoilerPolicy']) str(s[k], `sheet.${k}`);
  if (!['male', 'female'].includes(s.gender)) err('sheet.gender must be male or female');
  if (s.ageAtStory !== a.age) err('sheet.ageAtStory must equal app.age');
  for (const k of ['work', 'author', 'authorBornDied', 'firstPublished', 'publicDomainBasis', 'ageBasis']) if (!s.source?.[k]) err(`sheet.source.${k}: missing`);
  for (const k of ['period', 'place', 'socialClass', 'dailyLife', 'technology', 'socialRules', 'anachronismHandling']) if (!s.era?.[k]) err(`sheet.era.${k}: missing`);
  for (const k of ['summary', 'build', 'face', 'hair', 'eyes', 'dress', 'mannerisms']) if (!s.appearance?.[k]) err(`sheet.appearance.${k}: missing`);
  arr(s.relationships, 'sheet.relationships', 5, 10);
  const p = s.personality || {};
  const pr = { coreTraits: [6, 10], values: [4, 8], fears: [3, 6], desires: [3, 6], flaws: [3, 6], strengths: [3, 6], contradictions: [2, 4], quirks: [3, 6], habits: [3, 6], likes: [5, 10], dislikes: [5, 10], secrets: [1, 3] };
  for (const [k, [lo, hi]] of Object.entries(pr)) arr(p[k], `sheet.personality.${k}`, lo, hi);
  for (const k of ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism']) if (!(p.bigFive?.[k] >= 0 && p.bigFive?.[k] <= 100)) err(`sheet.personality.bigFive.${k}: 0-100`);
  for (const k of ['summary', 'mbti', 'enneagram', 'attachmentStyle', 'conflictStyle', 'decisionStyle', 'socialEnergy', 'moralCompass', 'sourceOfJoy', 'growthEdge']) if (!p[k]) err(`sheet.personality.${k}: missing`);
  const sp = s.speech || {};
  for (const k of ['register', 'rhythm', 'formsOfAddress']) if (!sp[k]) err(`sheet.speech.${k}: missing`);
  arr(sp.vocabulary, 'sheet.speech.vocabulary', 8, 15); arr(sp.verbalTics, 'sheet.speech.verbalTics', 3, 6); arr(sp.neverSays, 'sheet.speech.neverSays', 3, 6);
  arr(sp.sampleLines, 'sheet.speech.sampleLines', 10).forEach((x, i) => str(x, `sheet.speech.sampleLines[${i}]`, 10, 300));
  const t = s.texting || {};
  for (const k of ['length', 'punctuation', 'capitalisation', 'timing', 'signOff']) if (!t[k]) err(`sheet.texting.${k}: missing`);
  arr(t.quirks, 'sheet.texting.quirks', 3, 6); arr(t.sampleThread, 'sheet.texting.sampleThread', 4, 6);
  for (const k of ['style', 'targets', 'example']) if (!s.humor?.[k]) err(`sheet.humor.${k}: missing`);
  const e = s.emotional || {};
  arr(e.softensWhen, 'sheet.emotional.softensWhen', 3, 5); arr(e.woundedBy, 'sheet.emotional.woundedBy', 3, 5); arr(e.angeredBy, 'sheet.emotional.angeredBy', 3, 5); arr(e.copesBy, 'sheet.emotional.copesBy', 2, 4); arr(e.comfortsOthersBy, 'sheet.emotional.comfortsOthersBy', 2, 4);
  const af = s.affection || {};
  for (const k of ['howTheyFlirt', 'loveLanguage', 'jealousy', 'romanticIdeal', 'firstDateIdea']) if (!af[k]) err(`sheet.affection.${k}: missing`);
  arr(af.signsTheyLikeYou, 'sheet.affection.signsTheyLikeYou', 3, 5); arr(af.dealBreakers, 'sheet.affection.dealBreakers', 2, 4);
  arr(s.boundaries, 'sheet.boundaries', 4, 8);
  const cv = s.conversation || {};
  arr(cv.favouriteTopics, 'sheet.conversation.favouriteTopics', 5, 8); arr(cv.avoidsTopics, 'sheet.conversation.avoidsTopics', 2, 5); arr(cv.questionsTheyAsk, 'sheet.conversation.questionsTheyAsk', 5, 8); arr(cv.storiesTheyTell, 'sheet.conversation.storiesTheyTell', 3, 5);
  for (const k of ['accent', 'pitch', 'pace', 'timbre', 'tts', 'elevenLabsDesignPrompt']) if (!s.voiceNotes?.[k]) err(`sheet.voiceNotes.${k}: missing`);
  arr(s.canonFacts, 'sheet.canonFacts', 8, 15); arr(s.inferences, 'sheet.inferences', 5, 15); arr(s.contentNotes, 'sheet.contentNotes', 1, 8);

  // Every chat line in the app half must be unique.
  const lines = [a.opener, ...(a.about || []), ...(a.topics || []).map((t) => t.line), ...(a.defaults || []), ...(a.questions || []), ...(x.topics || []).flat(), ...(x.asked || []), ...(x.more || []), ...(c.leveled || []).flat()];
  const seen = new Set();
  for (const ln of lines) { if (seen.has(ln)) err(`duplicate line: "${String(ln).slice(0, 60)}"`); seen.add(ln); }
  return errs;
}

const dir = new URL('../server/classics/characters/', import.meta.url);
const files = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => new URL(f, dir).pathname);
let bad = 0;
for (const f of files) {
  let c;
  try { c = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { console.log(`${f}: invalid JSON: ${e.message}`); bad++; continue; }
  const errs = validate(c, f);
  if (errs.length) { bad++; console.log(`${path.basename(f)}: ${errs.length} problem(s)\n  - ${errs.join('\n  - ')}`); }
  else console.log(`${path.basename(f)}: ok`);
}
console.log(`${files.length - bad}/${files.length} valid`);
process.exitCode = bad ? 1 : 0;

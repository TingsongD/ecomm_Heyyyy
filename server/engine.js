// Scripted reply engine. Each character has its own lines; shared pools cover common intents.
// If OPENAI_API_KEY is set, free-text replies are written by a model instead (see ai.js).
import { createHash, randomUUID } from 'node:crypto';
import { CRISIS_LINES } from './support.js';
export { isCrisis } from './support.js';
import { byId } from './characters.js';
import { EXTRA, LEVELED } from './lines.js';

const SHARED = {
  greeting: ['Hey, you.', 'There you are.', 'Hi! Good timing.'],
  compliment: [
    'Careful, I will start believing you.',
    'That is a kind thing to say. I am keeping it.',
    'You are not so bad yourself, for the record.',
  ],
  sad: [
    'I am sorry. That sounds heavy. Do you want to talk about it, or do you want a distraction?',
    'That is rough. I am here, and I am not in a hurry.',
  ],
  laugh: ['Good, I was hoping that would land.', 'I made you laugh. Counting that as a win for today.'],
  bye: ['Go, go. Write to me later?', 'Okay. Talk soon. I mean that.'],
  thanks: ['Any time.', 'You do not have to thank me. But I like that you did.'],
  sorry: [
    'Thank you for saying that. Forgotten, properly.',
    'It\u2019s fine. Really. Tell me something good instead.',
    'Apology accepted. I\u2019m not one to keep score.',
  ],
  rude: [
    'Okay. That was unkind. I am going to let it sit there for a second.',
    'I do not love being talked to like that.',
  ],
  short: [
    'That is all I get? Give me a little more.', 'Mm. And?', 'Go on, I can tell there\u2019s more.',
    'One word? I\u2019ll take it, but I\u2019m curious.', 'Okay. Now the long version.', 'I\u2019m listening. Take your time.',
  ],
  memory: [
    'You\u2019re testing me. I remember how it felt to read more than the exact words, which is a terrible excuse. Tell me again?',
    'Say it once more and I\u2019ll hold on to it properly this time.',
  ],
  askBack: ['What about you?', 'Your turn.', 'And you?'],
};

/** The next thing to say to someone in crisis. No points, prompts or photos come with it. */
export function planCrisis(state) {
  const text = CRISIS_LINES[Math.min(state.crisis || 0, CRISIS_LINES.length - 1)];
  state.crisis = (state.crisis || 0) + 1;
  state.care = 3;
  state.pending = null;
  return { messages: [{ kind: 'text', text }], delta: 0 };
}

// For the few messages after that, scripted characters stay with the person instead of going back to small talk.
const CARE_LINES = [
  'I’m here, and I’m in no hurry. Have you been able to reach someone?',
  'Thank you for staying and talking. One small thing at a time: could you sit somewhere you feel safe, with someone near you or on the phone?',
  'You don’t have to be cheerful for me. If it gets heavier, 988 in the US and Canada, or your local emergency number, answers at any hour.',
];

const PATTERNS = [
  // Harsh words only count when they are aimed at the character.
  ['rude', /\b(shut up|go away|(i )?hate you|you(['’]re| are| look| sound)? (such )?(an? )?(so |really |very |pretty |kind of )?(boring|stupid|ugly|dumb|annoying|an idiot|a loser|idiot|loser)|you (idiot|loser))\b/i],
  ['sorry', /\b(sorry|apologi[sz]e|my bad|didn['’]?t mean (it|that))\b/i],
  ['bye', /^\W*(ok(ay)?,? )?(bye|goodnight|good night|gtg|talk later|gotta go|i (have to|should|need to) go)\b|\bsee you( later| soon| tomorrow| then)?\W*$/i],
  ['thanks', /\b(thanks|thank you|thx)\b/i],
  ['sad', /\b(?<!you (ever )?(get |feel |been )?)(sad|lonely|awful|terrible|bad day|rough day|exhausted|depress|anxious|cried|crying|miserable)\b/i],
  ['compliment', /\b(you('re| are) (so |really |very )?(cute|funny|sweet|great|amazing|lovely|cool|smart|kind|beautiful|handsome|interesting)|i like you|love talking|miss(ed)? you)\b/i],
  ['name', /\b(what(['’]s| is) my name|do you (know|remember) my name|who am i)\b/i],
  ['memory', /\b(what did i (tell|say)|do you remember (what|when|that))\b/i],
  ['laugh', /\b(haha+|lol|lmao|hehe)\b|😂|🤣|😆|😄/i],
  ['about', /\b(what do you do|about (yourself|you)|who are you|your (job|work)|what(['’]s| is) your (story|deal))\b/i],
  ['howareyou', /\b(how are you|how(['’]s| is) it going|how(['’]s| was) your (day|night)|what(['’]s| are) you (up to|doing))\b/i],
  ['greeting', /^\s*(hi|hey+|hello|yo|hiya|good (morning|evening|afternoon))\b/i],
];

/** True when `key` starts a word in `text` ("tea" matches "teas", not "team" or "steam"). */
function hasWord(text, key) {
  const k = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${k}(s|es|ed|ing|er|ers)?($|[^a-z0-9])`).test(text);
}

function pick(pool, used) {
  const fresh = pool.filter((l) => !used.includes(l));
  // Once every line has been said, reuse the one said longest ago.
  const line = fresh.length
    ? fresh[Math.floor(Math.random() * fresh.length)]
    : [...pool].sort((a, b) => used.lastIndexOf(a) - used.lastIndexOf(b))[0];
  used.push(line);
  if (used.length > 300) used.splice(0, used.length - 300);
  return line;
}

export function detectIntent(text) {
  for (const [name, re] of PATTERNS) if (re.test(text)) return name;
  return null;
}

/**
 * Plans the character's turn. Returns { messages: [{kind, text, meta}], delta } and mutates `state`.
 * state: { used: [], userCount, promptIdx, pending, postcardSent }
 */
export function planReply(characterId, state, { text, choiceId, name, level = 0 }) {
  const c = byId[characterId];
  state.used ||= [];
  state.promptIdx ||= 0;
  const out = [];
  let delta = 1;
  if (state.care > 0) {
    state.care -= 1;
    return { messages: [{ kind: 'text', text: CARE_LINES[2 - state.care] }], delta: 0 };
  }

  const pending = state.pending;
  state.pending = null;
  const choice = pending && choiceId != null ? c.prompts[pending.prompt]?.choices[choiceId] : null;

  if (choice) {
    out.push({ kind: 'text', text: choice.reply });
    delta = choice.delta;
  } else {
    const intent = detectIntent(text);
    const x = EXTRA[c.id];
    const lower = text.toLowerCase();
    const defaults = [...c.defaults, ...x.more, ...LEVELED[c.id].slice(0, level + 1).flat()];
    const isQuestion = /\?/.test(text) || /^\s*(what|why|how|when|where|who|which|do|does|did|are|is|can|could|would|will|have|has)\b/i.test(text);
    // The first topic with something new to say wins; its own line comes before the follow-ups.
    let topicLine = null;
    c.topics.forEach((t, i) => {
      if (topicLine || ![...t.keys, ...x.keys[i]].some((k) => hasWord(lower, k))) return;
      // A question gets the lines that say something about the character before the one that asks back.
      const lines = isQuestion ? [...x.topics[i], t.line] : [t.line, ...x.topics[i]];
      topicLine = lines.find((l) => !state.used.includes(l)) || null;
    });
    if (intent === 'rude') {
      out.push({ kind: 'text', text: pick(SHARED.rude, state.used) });
      delta = -4;
    } else if (intent === 'name') {
      out.push({ kind: 'text', text: name ? `${name}. I don\u2019t forget the name of someone I like talking to.` : 'You never told me. Go on, what is it?' });
    } else if (intent === 'memory') {
      out.push({ kind: 'text', text: pick(SHARED.memory, state.used) });
    } else if (intent === 'about') {
      out.push({ kind: 'text', text: pick(c.about, state.used) });
    } else if (topicLine) {
      state.used.push(topicLine);
      out.push({ kind: 'text', text: topicLine });
      delta = 3;
    } else if (intent === 'howareyou') {
      const last = c.topics.length - 1;
      const day = [...x.topics[last], ...x.asked].find((l) => !state.used.includes(l)) || pick(x.asked, state.used);
      if (!state.used.includes(day)) state.used.push(day);
      out.push({ kind: 'text', text: `${day} ${pick(SHARED.askBack, state.used)}` });
    } else if (intent && SHARED[intent]) {
      out.push({ kind: 'text', text: pick(SHARED[intent], state.used) });
      if (intent === 'compliment' || intent === 'sorry') delta = 2;
    } else if (isQuestion) {
      out.push({ kind: 'text', text: pick(x.asked, state.used) });
    } else if (text.trim().length < 4 && /[a-z]/i.test(text)) {
      out.push({ kind: 'text', text: pick(SHARED.short, state.used) });
      delta = 0;
    } else {
      out.push({ kind: 'text', text: pick(defaults, state.used) });
    }
  }

  // Apply the repeat rule to every free-text intent, including compliments,
  // questions and topics. Do not turn repeated abuse into a free pass.
  if (!choice) {
    const phrase = text.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\p{Cf}\s]+/gu, ' ').trim();
    const key = createHash('sha256').update(phrase).digest('hex');
    const recent = state.recent || [];
    const repeated = !phrase || phrase === state.said || recent.includes(key);
    state.recent = [key, ...recent.filter((k) => k !== key)].slice(0, 32);
    delete state.said;
    if (repeated) return { messages: out, delta: Math.min(delta, 0), repeated: true };
  }

  // Beats layered on top of the direct reply.
  const n = state.userCount = (state.userCount || 0) + 1;
  if (n >= 4 && !state.postcardSent && delta >= 0) {
    state.postcardSent = true;
    out.push({ kind: 'postcard', text: c.postcard.caption, meta: { scene: c.postcard.scene, locked: true } });
  } else if (n % 3 === 0 && state.promptIdx < c.prompts.length && delta >= 0) {
    const idx = state.promptIdx++;
    state.pending = { prompt: idx, id: randomUUID() };
    out.push({
      kind: 'text',
      text: c.prompts[idx].q,
      meta: { choices: c.prompts[idx].choices.map((ch, i) => ({ id: `${state.pending.id}.${i}`, text: ch.text })) },
    });
  } else if (!choice && delta > 0 && n % 2 === 0) {
    const unused = c.questions.filter((q) => !state.used.includes(q));
    if (unused.length) out.push({ kind: 'text', text: pick(unused, state.used) });
  }
  return { messages: out, delta };
}

/** Human-feeling delay before a message appears, in ms. */
export function typingEta(text) {
  return Math.min(6500, 900 + text.length * 28);
}

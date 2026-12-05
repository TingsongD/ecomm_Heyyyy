// Scripted reply engine. Each character has its own lines; shared pools cover common intents.
// If OPENAI_API_KEY is set, free-text replies are written by a model instead (see llmReply).
import { byId } from './characters.js';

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
  rude: [
    'Okay. That was unkind. I am going to let it sit there for a second.',
    'I do not love being talked to like that.',
  ],
  short: ['That is all I get? Give me a little more.', 'Mm. And?'],
  askBack: ['What about you?', 'Your turn.', 'And you?'],
};

const PATTERNS = [
  ['rude', /\b(shut up|stupid|idiot|hate you|you(['’]re| are) (so |really |very )?boring|ugly|dumb|go away|loser)\b/i],
  ['bye', /\b(bye|goodnight|good night|gtg|see you|talk later|gotta go)\b/i],
  ['thanks', /\b(thanks|thank you|thx)\b/i],
  ['sad', /\b(sad|lonely|awful|terrible|bad day|rough day|exhausted|depress|anxious|cried|crying|miserable)\b/i],
  ['compliment', /\b(you('re| are) (so |really |very )?(cute|funny|sweet|great|amazing|lovely|cool|smart|kind|beautiful|handsome|interesting)|i like you|love talking|miss(ed)? you)\b/i],
  ['laugh', /\b(haha+|lol|lmao|hehe|😂|🤣)\b/i],
  ['about', /\b(what do you do|about (yourself|you)|who are you|your (job|work)|what('s| is) your (story|deal))\b/i],
  ['howareyou', /\b(how are you|how('s| is) it going|how('s| was) your (day|night)|what('s| are) you (up to|doing))\b/i],
  ['greeting', /^\s*(hi|hey+|hello|yo|hiya|good (morning|evening|afternoon))\b/i],
];

function pick(pool, used) {
  const fresh = pool.filter((l) => !used.includes(l));
  const from = fresh.length ? fresh : pool;
  const line = from[Math.floor(Math.random() * from.length)];
  used.push(line);
  if (used.length > 40) used.splice(0, used.length - 40);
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
export function planReply(characterId, state, { text, choiceId }) {
  const c = byId[characterId];
  state.used ||= [];
  state.userCount = (state.userCount || 0) + 1;
  state.promptIdx ||= 0;
  const out = [];
  let delta = 1;

  const pending = state.pending;
  state.pending = null;
  const choice = pending && choiceId != null ? c.prompts[pending.prompt]?.choices[choiceId] : null;

  if (choice) {
    out.push({ kind: 'text', text: choice.reply });
    delta = choice.delta;
  } else {
    const intent = detectIntent(text);
    const topic = c.topics.find((t) => t.keys.some((k) => text.toLowerCase().includes(k)));
    if (intent === 'rude') {
      out.push({ kind: 'text', text: pick(SHARED.rude, state.used) });
      delta = -5;
    } else if (intent === 'about') {
      out.push({ kind: 'text', text: pick(c.about, state.used) });
    } else if (topic && !state.used.includes(topic.line)) {
      state.used.push(topic.line);
      out.push({ kind: 'text', text: topic.line });
      delta = 3;
    } else if (intent === 'howareyou') {
      out.push({ kind: 'text', text: `${pick(c.defaults, state.used)} ${pick(SHARED.askBack, state.used)}` });
    } else if (intent && SHARED[intent]) {
      out.push({ kind: 'text', text: pick(SHARED[intent], state.used) });
      if (intent === 'compliment') delta = 2;
    } else if (text.trim().length < 4) {
      out.push({ kind: 'text', text: pick(SHARED.short, state.used) });
      delta = 0;
    } else {
      delta = text.length > 60 ? 2 : 1;
      out.push({ kind: 'text', text: pick(c.defaults, state.used) });
    }
  }

  // Beats layered on top of the direct reply.
  const n = state.userCount;
  if (n >= 4 && !state.postcardSent && delta >= 0) {
    state.postcardSent = true;
    out.push({ kind: 'postcard', text: c.postcard.caption, meta: { scene: c.postcard.scene, locked: true } });
  } else if (n % 3 === 0 && state.promptIdx < c.prompts.length && delta >= 0) {
    const idx = state.promptIdx++;
    state.pending = { prompt: idx };
    out.push({
      kind: 'text',
      text: c.prompts[idx].q,
      meta: { choices: c.prompts[idx].choices.map((ch, i) => ({ id: i, text: ch.text })) },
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

/** Optional model-written reply for free text. Returns null on any failure so the script takes over. */
export async function llmReply(characterId, history, levelName) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const c = byId[characterId];
  try {
    const res = await fetch(`${process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        max_tokens: 160,
        messages: [
          {
            role: 'system',
            content:
              `You are ${c.name}, ${c.age}, ${c.role}. ${c.bio} Interests: ${c.interests.join(', ')}. ` +
              `You are texting someone you matched with; your relationship is "${levelName}". ` +
              'Reply in character in one to three short sentences. No emojis, no stage directions, never mention being an AI.',
          },
          ...history.map((m) => ({ role: m.sender === 'user' ? 'user' : 'assistant', content: m.text })),
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  }
}

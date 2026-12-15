// Model-written replies, generated pictures, and voice messages heard and spoken, through an OpenAI-compatible API.
// Everything here returns null on failure so the scripted engine takes over.
import fs from 'node:fs';
import { byId, firstName } from './characters.js';
import { CLASSICS } from './classics/index.js';

// How each character looks in their profile photos (public/people), which were generated from these lines.
export const APPEARANCE = {
  juno: 'a woman of about 29 with dark brown skin, short black curls, a round face, a coral top and headphones around her neck',
  mateo: 'a man of about 31 with tan skin, short dark brown hair, a trimmed beard, a square face and a forest green shirt',
  wren: 'a woman of about 27 with fair freckled skin, long copper hair, round glasses and a cream jumper',
  dax: 'a person of about 26 with golden skin, spiky bright cyan hair, a long face and a black hoodie',
  priya: 'a woman of about 30 with brown skin, black hair in a bun, small earrings and a purple top',
  soren: 'a man of about 34 with fair skin, short sandy hair, light stubble, a navy captain’s cap and a navy jacket',
};
Object.assign(APPEARANCE, CLASSICS.APPEARANCE);

const base = () => process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';

async function post(path, body, timeoutMs) {
  const res = await fetch(base() + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

/**
 * history: [{ sender, text, image? }] oldest first, where image is a data URL the user sent.
 * Returns { text, photo } where photo is a short description of a picture to send, or null.
 */
async function reply(characterId, history, { levelName, userName, mayPhoto, offer }) {
  const c = byId[characterId];
  const system =
    `You are ${c.name}, ${c.age}, ${c.role}. ${c.bio} Interests: ${c.interests.join(', ')}. ` +
    `You are texting ${userName || 'someone'}, who you matched with; your relationship is "${levelName}". ` +
    'Reply in character in one to three short sentences. No emojis, no stage directions, never mention being an AI. ' +
    'You can see every picture attached to their messages: react to what is actually in it (objects, place, clothes, mood), and never say you cannot see an attached picture or cannot tell what is in it. ' +
    (mayPhoto
      ? 'You can send a picture of your own: do it when they ask for one, or occasionally when showing something beats describing it. '
      : 'Do not send a picture this time. ') +
    (offer
      ? `Right after this reply you send them a ${offer.kind === 'gift_card' ? 'gift card' : 'coupon code'}: ${JSON.stringify(offer.title)}${offer.value ? ` (${JSON.stringify(offer.value)})` : ''}. Say so warmly in your own voice, even if you said earlier that you had nothing to give: you have this one now. Do not write the code itself; it arrives as its own message. `
      : 'You have no coupon code or gift card to give right now: never make up a code, a discount or a gift card. ') +
    'Answer with JSON only: {"reply": string, "photo": string or null, "mood": integer}. ' +
    '"mood" is how their last message made you feel about them, from -4 (hurt or put off) through 0 (neutral, filler or small talk) to 3 (genuinely moved or delighted); most messages are 0 or 1. ' +
    '"photo" is a one-sentence description of the picture you send ' +
    '(what is in it and where), written about yourself in the third person if you are in it; null for no picture. ' +
    `When they ask for a selfie or a picture of you, "photo" must say that ${firstName(c)} is in the frame, face visible.`;
  const messages = history.map((m) => {
    if (m.sender !== 'user') return { role: 'assistant', content: JSON.stringify({ reply: m.text, photo: null, mood: 0 }) };
    if (!m.image) return { role: 'user', content: m.text };
    return {
      role: 'user',
      content: [{ type: 'text', text: m.text || 'Sent a picture.' }, { type: 'image_url', image_url: { url: m.image, detail: 'low' } }],
    };
  });
  try {
    const data = await post('/chat/completions', {
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      max_tokens: 260,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, ...messages],
    }, 20000);
    const out = JSON.parse(data.choices?.[0]?.message?.content || '{}');
    const text = typeof out.reply === 'string' ? out.reply.trim().slice(0, 600) : '';
    if (!text) return null;
    const photo = mayPhoto && typeof out.photo === 'string' && out.photo.trim() ? out.photo.trim().slice(0, 400) : null;
    const mood = Number.isInteger(out.mood) ? Math.max(-4, Math.min(3, out.mood)) : null;
    return { text, photo, mood };
  } catch (e) {
    console.error('AI reply failed:', e.message);
    return null;
  }
}

const people = new URL('../public/people/', import.meta.url);

/**
 * Returns { mime, data: Buffer } for a picture the character sends, or null.
 * It is made from their first profile photo, so the person in it is the one on their profile.
 */
async function picture(characterId, description) {
  const c = byId[characterId];
  const first = firstName(c);
  const model = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2';
  const prompt =
    `${description} A candid phone snapshot sent in a chat by ${first}, ${c.role.toLowerCase()}. ` +
    `${first} is the person in the reference picture (${APPEARANCE[characterId]}): wherever ${first} appears, keep exactly the same face, hair, skin tone and build, ` +
    `and the same painted style. If the picture described does not show ${first}, do not add ${first} to it. ` +
    'Warm, painterly illustration with natural light. No text, captions, watermarks or borders.';
  try {
    const form = new FormData();
    form.append('model', model);
    form.append('size', '1024x1024');
    form.append('quality', 'low');
    form.append('image', new Blob([fs.readFileSync(new URL(`${characterId}-1.jpg`, people))], { type: 'image/jpeg' }), 'reference.jpg');
    form.append('prompt', prompt);
    const res = await fetch(`${base()}/images/edits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      signal: AbortSignal.timeout(120000),
      body: form,
    });
    if (!res.ok) throw new Error(`/images/edits ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const b64 = (await res.json()).data?.[0]?.b64_json;
    return b64 ? { mime: 'image/png', data: Buffer.from(b64, 'base64') } : null;
  } catch (e) {
    console.error('AI picture failed:', e.message);
    return null;
  }
}

/** Returns the words spoken in a recording ('' when there are none), or null on failure. */
async function transcribe(mime, data) {
  try {
    const form = new FormData();
    form.append('model', process.env.OPENAI_STT_MODEL || 'gpt-4o-mini-transcribe');
    form.append('file', new Blob([data], { type: mime }), `voice.${{ mpeg: 'mp3', mp4: 'm4a' }[mime.split('/')[1]] || mime.split('/')[1]}`);
    const res = await fetch(`${base()}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      signal: AbortSignal.timeout(30000),
      body: form,
    });
    if (!res.ok) throw new Error(`/audio/transcriptions ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const { text } = await res.json();
    if (typeof text !== 'string') throw new Error('/audio/transcriptions returned no text');
    return text;
  } catch (e) {
    console.error('AI transcription failed:', e.message);
    return null;
  }
}

// Each character always speaks in the same voice.
const VOICES = { juno: 'coral', mateo: 'ash', wren: 'shimmer', dax: 'echo', priya: 'sage', soren: 'onyx' };
Object.assign(VOICES, CLASSICS.VOICES);

/** Returns { mime, data: Buffer } with the text spoken by the character, or null. */
async function speak(characterId, text) {
  const c = byId[characterId];
  try {
    const res = await fetch(`${base()}/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        model: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
        voice: VOICES[characterId],
        input: text,
        instructions:
          CLASSICS.TTS_INSTRUCTIONS[characterId] ||
          `Speak as ${c.name}, ${c.age}, ${c.role.toLowerCase()}, leaving a relaxed, warm voice message for someone they like.`,
        response_format: 'mp3',
      }),
    });
    if (!res.ok) throw new Error(`/audio/speech ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = Buffer.from(await res.arrayBuffer());
    return data.length ? { mime: 'audio/mpeg', data } : null;
  } catch (e) {
    console.error('AI voice failed:', e.message);
    return null;
  }
}

/** The AI the app uses, or null when no key is configured. */
export const envAi = () => (process.env.OPENAI_API_KEY ? { reply, picture, transcribe, speak } : null);

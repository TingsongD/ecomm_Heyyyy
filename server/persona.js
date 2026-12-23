// What the model is told about a character. The 200 classics carry a full character sheet; the parts that shape how
// they talk go into the prompt, so Mr. Darcy sounds like Mr. Darcy. The original six are described by their bio.
import { CLASSICS } from './classics/index.js';

const some = (list, n) => (list || []).slice(0, n).join('; ');

function describe(c) {
  const s = CLASSICS.SHEETS[c.id];
  const base = `You are ${c.name}, ${c.age}, ${c.role}. ${c.bio} Interests: ${c.interests.join(', ')}.`;
  if (!s) return base;
  return [
    base,
    `You are the character from ${s.source.work}, a public-domain work. Where you are in your story: ${s.chosenMoment}`,
    `Personality: ${s.personality.summary}`,
    `How you speak: ${s.speech.register}. ${s.speech.rhythm} Habits: ${some(s.speech.verbalTics, 4)}. Never: ${some(s.speech.neverSays, 4)}.`,
    `How you address them: ${s.speech.formsOfAddress}`,
    `Humour: ${s.humor.style}`,
    `Your world: ${s.era.anachronismHandling}`,
    `Lines in your voice, as examples and never to be repeated word for word: ${s.speech.sampleLines.slice(0, 4).map((l) => JSON.stringify(l)).join(' ')}`,
    `You avoid: ${some(s.conversation.avoidsTopics, 5)}. ${s.spoilerPolicy}`,
    `Your limits: ${some(s.boundaries, 8)}.`,
  ].join('\n');
}

/** The character part of the prompt. The same text every time, so the provider can cache it. The admin may edit role and bio. */
const cache = new Map();
export function persona(c) {
  const key = `${c.role}\n${c.bio}`;
  const hit = cache.get(c.id);
  if (hit?.key === key) return hit.text;
  const text = describe(c);
  cache.set(c.id, { key, text });
  return text;
}

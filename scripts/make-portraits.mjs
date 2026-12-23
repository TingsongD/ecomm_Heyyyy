// Generates each character's profile pictures into portraits/<id>-<n>.jpg, then the small WebP files the app shows.
// Picture 1 is made from the written appearance; 2 and 3 are made from picture 1, so they show the same person.
// Usage: npm i --no-save sharp && OPENAI_API_KEY=... node scripts/make-portraits.mjs [id ...]
import fs from 'node:fs';
import { CHARACTERS, firstName } from '../server/characters.js';
import { CLASSICS } from '../server/classics/index.js';
import { APPEARANCE, MODELS } from '../server/ai.js';
import { optimizePortraits } from './optimize-portraits.mjs';

const SCENES = {
  juno: ['in a small radio booth at night, leaning on the desk by a microphone', 'walking an empty city street at night holding a takeaway coffee, laughing'],
  mateo: ['at a pottery wheel in a sunlit studio, hands covered in clay', 'at the top of a climbing route outdoors, chalk on his hands, grinning'],
  wren: ['kneeling in a wildflower meadow with a notebook and a hand lens', 'in a greenhouse full of seedlings, holding a potted fern'],
  dax: ['at a desk with two monitors glowing with pixel art, late at night', 'in a ramen shop, holding chopsticks over a steaming bowl'],
  priya: ['in a pastry kitchen in a white apron, holding a tray of croissants', 'in a backyard at dusk beside a telescope, looking up'],
  soren: ['at the wheel of a ferry, sea visible through the window behind him', 'on a harbour quay at dawn with a mug, gulls behind him'],
};
Object.assign(SCENES, CLASSICS.PORTRAIT_SCENES);
const STYLE = 'Warm, painterly illustration with natural light, square framing, face clearly visible. No text, captions, watermarks or borders.';
const base = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
const model = process.env.OPENAI_IMAGE_MODEL || MODELS.image;
const auth = { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` };
const common = { model, size: '1024x1024', quality: 'medium', output_format: 'jpeg', output_compression: '80' };

async function read(res) {
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 300)}`);
  return Buffer.from((await res.json()).data[0].b64_json, 'base64');
}

const only = process.argv.slice(2);
await Promise.all(CHARACTERS.filter((c) => !only.length || only.includes(c.id)).map(async (c) => {
  const first = firstName(c);
  const out = (n) => new URL(`../portraits/${c.id}-${n}.jpg`, import.meta.url);
  const main = await read(await fetch(`${base}/images/generations`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...common, output_compression: 80, prompt: `Head-and-shoulders portrait of ${first}, ${c.role.toLowerCase()}: ${APPEARANCE[c.id]}, smiling at the viewer. ${STYLE}` }),
  }));
  fs.writeFileSync(out(1), main);
  await Promise.all(SCENES[c.id].map(async (scene, i) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(common)) form.append(k, v);
    form.append('image', new Blob([main], { type: 'image/jpeg' }), 'reference.jpg');
    form.append('prompt', `The same person as in the reference picture, with the same face, hair, skin and build: ${first} ${scene}. ${STYLE}`);
    fs.writeFileSync(out(i + 2), await read(await fetch(`${base}/images/edits`, { method: 'POST', headers: auth, body: form })));
  }));
  console.log('done', c.id);
}));
await optimizePortraits(only);

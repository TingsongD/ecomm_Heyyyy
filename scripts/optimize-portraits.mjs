// Turns the full-quality portraits in portraits/ into the small WebP files the app shows, in public/people.
// Run: npm i --no-save sharp && node scripts/optimize-portraits.mjs [id ...]
// To add portraits by hand, save them as portraits/<character id>-1.jpg to -3.jpg (jpg or png) and run this.
import fs from 'node:fs';
import { CHARACTERS } from '../server/characters.js';

const from = new URL('../portraits/', import.meta.url);
const to = new URL('../public/people/', import.meta.url);
const known = new Set(CHARACTERS.map((c) => c.id));

export async function optimizePortraits(only = []) {
  const { default: sharp } = await import('sharp');
  fs.mkdirSync(to, { recursive: true });
  let files = 0;
  let before = 0;
  let after = 0;
  for (const f of fs.readdirSync(from).sort()) {
    const m = /^(.+)-([123])\.(?:jpe?g|png)$/i.exec(f);
    if (!m || (only.length && !only.includes(m[1]))) continue;
    if (!known.has(m[1])) { console.warn(`skipped ${f}: no character has the id "${m[1]}"`); continue; }
    const source = fs.readFileSync(new URL(f, from));
    // The big one fills a phone screen; the small one is for avatars and thumbnails.
    for (const [suffix, size, quality] of [['', 900, 78], ['-s', 320, 75]]) {
      const out = await sharp(source).rotate().resize(size, size, { fit: 'cover', position: 'attention' }).webp({ quality, effort: 6 }).toBuffer();
      fs.writeFileSync(new URL(`${m[1]}-${m[2]}${suffix}.webp`, to), out);
      after += out.length;
    }
    files += 1;
    before += source.length;
  }
  console.log(`${files} portraits: ${Math.round(before / 1024)} KB of originals, ${Math.round(after / 1024)} KB to download`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await optimizePortraits(process.argv.slice(2));

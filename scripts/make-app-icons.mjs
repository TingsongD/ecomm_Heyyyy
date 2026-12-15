// Makes the Android and iOS app icons and splash screens from public/icon.svg.
// Run: npm i --no-save sharp && node scripts/make-app-icons.mjs
import sharp from 'sharp';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const BG = '#202020';
const svg = readFileSync('public/icon.svg', 'utf8');
// Square, full-bleed artwork (stores add their own corner mask).
const square = svg.replace(/<rect([^>]*)rx="\d+"/, '<rect$1');
// Wave and dot only, for the adaptive icon foreground and the splash.
const mark = svg.replace(/<rect[^>]*\/>/, '');

const png = (src, size) => sharp(Buffer.from(src), { density: 384 }).resize(size, size).png();

async function onCanvas(src, canvas, inner) {
  const art = await png(src, inner).toBuffer();
  return sharp({ create: { width: canvas.w, height: canvas.h, channels: 4, background: BG } })
    .composite([{ input: art, gravity: 'center' }]).png();
}

// iOS: one 1024 icon, no transparency allowed.
await png(square, 1024).flatten({ background: BG })
  .toFile('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png');
for (const f of readdirSync('ios/App/App/Assets.xcassets/Splash.imageset').filter((f) => f.endsWith('.png'))) {
  await (await onCanvas(mark, { w: 2732, h: 2732 }, 600))
    .toFile(join('ios/App/App/Assets.xcassets/Splash.imageset', f));
}

// Android launcher icons.
const res = 'android/app/src/main/res';
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, k] of Object.entries(dens)) {
  const dir = join(res, `mipmap-${d}`);
  await png(svg, Math.round(48 * k)).toFile(join(dir, 'ic_launcher.png'));
  const r = Math.round(48 * k);
  const circle = Buffer.from(`<svg width="${r}" height="${r}"><circle cx="${r / 2}" cy="${r / 2}" r="${r / 2}"/></svg>`);
  await png(square, r).composite([{ input: circle, blend: 'dest-in' }]).toFile(join(dir, 'ic_launcher_round.png'));
  // Adaptive foreground is 108dp with the safe zone in the middle 66dp.
  const fg = Math.round(108 * k);
  const art = await png(mark, Math.round(66 * k)).toBuffer();
  await sharp({ create: { width: fg, height: fg, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: art, gravity: 'center' }]).png().toFile(join(dir, 'ic_launcher_foreground.png'));
}
writeFileSync(join(res, 'values/ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BG}</color>\n</resources>\n`);

// Android splash screens.
for (const dir of readdirSync(res).filter((d) => d.startsWith('drawable'))) {
  const file = join(res, dir, 'splash.png');
  if (!existsSync(file)) continue;
  const { width, height } = await sharp(file).metadata();
  await (await onCanvas(mark, { w: width, h: height }, Math.round(Math.min(width, height) * 0.3))).toFile(file + '.tmp');
  writeFileSync(file, readFileSync(file + '.tmp'));
  (await import('node:fs')).rmSync(file + '.tmp');
}
console.log('icons and splash screens written');

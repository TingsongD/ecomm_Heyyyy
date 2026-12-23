// Writes .br and .gz copies of the built scripts and styles, so the server sends the smallest version without working for it.
import fs from 'node:fs';
import zlib from 'node:zlib';

const dir = new URL('../dist/assets/', import.meta.url);
let raw = 0;
let small = 0;
for (const f of fs.readdirSync(dir)) {
  if (!/\.(js|css|svg)$/.test(f)) continue;
  const data = fs.readFileSync(new URL(f, dir));
  if (data.length < 1024) continue;
  const br = zlib.brotliCompressSync(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length } });
  fs.writeFileSync(new URL(`${f}.br`, dir), br);
  fs.writeFileSync(new URL(`${f}.gz`, dir), zlib.gzipSync(data, { level: 9 }));
  raw += data.length;
  small += br.length;
}
console.log(`compressed scripts and styles: ${Math.round(raw / 1024)} KB to ${Math.round(small / 1024)} KB`);

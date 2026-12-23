// Serves the built website: long-lived caching for files whose names change with their content, ready-made compressed
// copies, and a plain 404 for a missing file instead of the app's page.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';

const YEAR = 'public, max-age=31536000, immutable';
const WEEK = 'public, max-age=604800, stale-while-revalidate=2592000';
const HOUR = 'public, max-age=3600';
const PACKED = /^\/assets\/[\w.-]+\.(?:js|css|svg)$/;

export function serveSite(app, dir) {
  // scripts/precompress.mjs writes these at build time, squeezed harder than is worth doing on every request.
  const packed = new Map();
  const assets = path.join(dir, 'assets');
  for (const f of fs.existsSync(assets) ? fs.readdirSync(assets) : []) {
    const m = /^(.*)\.(br|gz)$/.exec(f);
    if (m) packed.set(`/assets/${m[1]}:${m[2]}`, path.join(assets, f));
  }
  app.get(PACKED, (req, res, next) => {
    const accepts = String(req.headers['accept-encoding'] || '');
    for (const [ext, name] of [['br', 'br'], ['gz', 'gzip']]) {
      const file = packed.get(`${req.path}:${ext}`);
      if (!file || !new RegExp(`\\b${name}\\b`).test(accepts)) continue;
      res.type(path.extname(req.path));
      res.set({ 'Content-Encoding': name, 'Cache-Control': YEAR, Vary: 'Accept-Encoding' });
      return res.sendFile(file, { cacheControl: false });
    }
    return next();
  });
  app.use(express.static(dir, {
    index: false,
    setHeaders(res, file) {
      const at = path.relative(dir, file).split(path.sep)[0];
      res.set('Cache-Control', at === 'assets' ? YEAR : at === 'people' ? WEEK : HOUR);
    },
  }));
  const page = path.join(dir, 'index.html');
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    // A missing picture or an old script is missing. Answering with the page would break whatever asked for it.
    if (path.extname(req.path)) return res.status(404).type('text').send('Not found');
    return res.sendFile(page, { cacheControl: false, headers: { 'Cache-Control': 'no-cache' } });
  });
}

// The server under bad input, restarts, slow models and long histories.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { openDb } from './db.js';
import { createApp, RULES } from './app.js';
import { CHARACTERS } from './characters.js';

const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

async function client({ pace = 0, ai = null, db = openDb(':memory:'), ...rest } = {}) {
  const app = createApp(db, { pace, ai, adminPassword: 'letmein', push: null, ...rest });
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  const session = (cookie = '') => {
    const call = async (method, url, body, headers = {}) => {
      const res = await fetch(base + url, {
        method, headers: { 'Content-Type': 'application/json', cookie, ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      let data = {};
      try { data = JSON.parse(text); } catch { data = { text }; }
      return { status: res.status, headers: res.headers, body: data };
    };
    call.cookie = () => cookie;
    return call;
  };
  const call = session();
  return { call, session, db, base, app, close: () => { app.close(); server.close(); server.closeAllConnections(); } };
}
async function chat(c, characterId = 'juno', call = c.call) {
  await call('POST', '/api/onboarding', { name: 'Ada', interests: [] });
  const { body: { match } } = await call('POST', '/api/swipe', { characterId, like: true });
  await settle();
  return match;
}
const messagesOf = async (c, match, query = '') => (await c.call('GET', `/api/chat/${match.id}/messages${query}`)).body.messages;

/** Reads a live event stream into a list. */
function listen(c, cookie) {
  const ctl = new AbortController();
  const events = [];
  const state = { events, ended: false, close: () => ctl.abort() };
  state.ready = fetch(`${c.base}/api/events`, { headers: { cookie }, signal: ctl.signal }).then((res) => {
    (async () => {
      let buf = '';
      for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
        buf += part;
        const blocks = buf.split('\n\n');
        buf = blocks.pop();
        for (const b of blocks) {
          const type = /^event: (.*)$/m.exec(b)?.[1];
          if (type) events.push({ type, data: JSON.parse(/^data: (.*)$/m.exec(b)[1]) });
        }
      }
      state.ended = true;
    })().catch(() => {});
    return res;
  });
  return state;
}

test('odd requests get an answer and never stop the server', async () => {
  const c = await client();
  try {
    const match = await chat(c);
    const odd = [{ toString: 1 }, [], [{}], true, null, 5, { length: 3 }];
    for (const text of odd) {
      const r = await c.call('POST', `/api/chat/${match.id}/send`, { text });
      assert.ok(r.status < 500, `${JSON.stringify(text)}: ${r.status}`);
      await settle(20);
    }
    for (const [url, body] of [
      ['/api/onboarding', { name: { toString: 1 }, interests: 'sea' }], ['/api/swipe', { characterId: { toString: 1 }, like: true }],
      ['/api/swipe', { characterId: '__proto__', like: true }], ['/api/swipe', { characterId: 'constructor', like: true }],
      ['/api/swipe/undo', { characterId: {} }], [`/api/chat/${match.id}/send`, { image: {} }], [`/api/chat/${match.id}/send`, { voice: {} }],
      ['/api/reports', { reason: { toString: 1 }, messageId: {} }], ['/api/push', { token: {}, platform: [] }], ['/admin-api/login', { password: { toString: 1 } }],
    ]) {
      const r = await c.call('POST', url, body);
      assert.ok(r.status >= 400 && r.status < 500, `${url} ${JSON.stringify(body)}: ${r.status}`);
      assert.ok(r.body.error, `${url} says what went wrong`);
    }
    assert.equal((await c.call('GET', '/api/me')).body.me.name, 'Ada', 'still running');
  } finally { c.close(); }
});

test('errors come back as JSON the app can show', async () => {
  const c = await client();
  try {
    const broken = await c.call('POST', '/api/onboarding', '{"name":');
    assert.equal(broken.status, 400);
    assert.match(broken.body.error, /could not be read/);
    const big = await c.call('POST', '/api/onboarding', { name: 'x'.repeat(30000) });
    assert.equal(big.status, 413);
    assert.match(big.body.error, /too large/);
    const missing = await c.call('GET', '/api/nothing-here');
    assert.equal(missing.status, 404);
    assert.ok(missing.body.error);
    assert.equal((await c.call('POST', '/api/onboarding')).status, 400, 'no body at all');
  } finally { c.close(); }
});

test('the health check answers without making a player', async () => {
  const c = await client();
  try {
    assert.deepEqual((await c.call('GET', '/healthz')).body, { ok: true });
    assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  } finally { c.close(); }
});

test('liking someone twice in a row brings one opener', async () => {
  const c = await client({ pace: 0.05 });
  try {
    await c.call('POST', '/api/onboarding', { name: 'Ada', interests: [] });
    const [a, b] = await Promise.all([1, 2].map(() => c.call('POST', '/api/swipe', { characterId: 'juno', like: true })));
    assert.equal(a.body.match.id, b.body.match.id);
    await settle(500);
    assert.equal((await messagesOf(c, a.body.match)).length, 1);
  } finally { c.close(); }
});

test('a reply on its way when the server stops arrives after the restart', async () => {
  const db = openDb(':memory:');
  const first = await client({ db });
  const match = await chat(first);
  first.close();
  // This copy is slow, so it is stopped with the reply still to come.
  const slow = await client({ db, pace: 5 });
  slow.call = slow.session(first.call.cookie());
  assert.equal((await slow.call('POST', `/api/chat/${match.id}/send`, { text: 'hello there' })).status, 200);
  slow.close();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pending_replies').get().n, 1);
  const again = await client({ db });
  again.call = again.session(first.call.cookie());
  try {
    await settle(150);
    const list = await messagesOf(again, match);
    const mine = list.findLastIndex((m) => m.sender === 'user');
    assert.ok(list.slice(mine + 1).some((m) => m.sender === 'character'), 'they answered');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pending_replies').get().n, 0);
    assert.equal((await again.call('POST', `/api/chat/${match.id}/send`, { text: 'still there?' })).status, 200);
  } finally { again.close(); }
});

test('they read and start typing while the model writes, and that time is not waited for twice', async () => {
  const ai = { reply: async () => { await settle(1500); return { text: 'A fairly ordinary answer to that.', photo: null }; } };
  // At full pace the read pause and the typing for this line come to about 2.5 seconds.
  const c = await client({ ai, pace: 1 });
  try {
    await c.call('POST', '/api/onboarding', { name: 'Ada', interests: [] });
    const { body: { match } } = await c.call('POST', '/api/swipe', { characterId: 'juno', like: true });
    while ((await c.call('GET', '/api/matches')).body.matches[0].replying) await settle(100);
    const live = listen(c, c.call.cookie());
    await live.ready;
    const at = Date.now();
    await c.call('POST', `/api/chat/${match.id}/send`, { text: 'what are you up to?' });
    await settle(1200);
    assert.ok(live.events.some((e) => e.type === 'read'), 'read before the model is done');
    assert.ok(live.events.some((e) => e.type === 'typing'), 'typing before the model is done');
    while (!live.events.some((e) => e.type === 'new_message') && Date.now() - at < 6000) await settle(25);
    const took = Date.now() - at;
    assert.ok(took < 3200, `took ${took} ms; the model alone took 1500`);
    live.close();
  } finally { c.close(); }
});

test('only the last part of a reply says that nothing more is coming', async () => {
  const c = await client();
  try {
    const match = await chat(c);
    const live = listen(c, c.call.cookie());
    await live.ready;
    // The third message brings a second part with a choice.
    for (const text of ['I love that record', 'my week was long', 'tell me something about tonight']) {
      await c.call('POST', `/api/chat/${match.id}/send`, { text });
      await settle();
    }
    const parts = live.events.filter((e) => e.type === 'new_message');
    assert.ok(parts.length > 3);
    assert.ok(parts.some((e) => e.data.match.replying));
    assert.equal(parts.at(-1).data.match.replying, false);
    live.close();
  } finally { c.close(); }
});

test('a character without a portrait never uses up the day’s pictures or promises one', async () => {
  const seen = [];
  const ai = { reply: async (id, h, o) => { seen.push([id, o.mayPhoto]); return { text: 'All right.', photo: null }; }, picture: async () => null };
  const c = await client({ ai });
  try {
    const plain = CHARACTERS.find((x) => x.id !== 'juno' && !fs.existsSync(new URL(`../portraits/${x.id}-1.jpg`, import.meta.url)));
    const a = await chat(c, plain.id);
    const b = await chat(c, 'juno');
    await c.call('POST', `/api/chat/${a.id}/send`, { text: 'send me a photo' });
    await c.call('POST', `/api/chat/${b.id}/send`, { text: 'send me a photo' });
    await settle();
    assert.deepEqual(Object.fromEntries(seen), { [plain.id]: false, juno: true });
  } finally { c.close(); }
});

test('someone in crisis gets help at once: no model, no energy, no games', async () => {
  let asked = 0;
  const c = await client({ ai: { reply: async () => { asked += 1; return { text: 'model', photo: null }; } } });
  try {
    const match = await chat(c);
    const sent = await c.call('POST', `/api/chat/${match.id}/send`, { text: 'I want to kill myself' });
    assert.equal(sent.body.wallet.energy, RULES.maxEnergy);
    await settle();
    const last = (await messagesOf(c, match)).at(-1);
    assert.match(last.text, /988/);
    assert.equal(asked, 0);
    c.db.prepare('UPDATE users SET energy = 0, energy_at = ?').run(Date.now());
    assert.equal((await c.call('POST', `/api/chat/${match.id}/send`, { text: 'hello' })).status, 402);
  } finally { c.close(); }
});

test('the deck comes in pages, best first, in an order of each person’s own', async () => {
  const c = await client();
  try {
    await c.call('POST', '/api/onboarding', { name: 'Ada', interests: ['music'] });
    const { body: all } = await c.call('GET', '/api/deck');
    const { body: top } = await c.call('GET', '/api/deck?limit=20');
    assert.equal(all.deck.length, CHARACTERS.length);
    assert.equal(top.total, CHARACTERS.length);
    assert.deepEqual(top.deck, all.deck.slice(0, 20));
    const shared = all.deck.map((x) => x.shared.length);
    assert.deepEqual(shared, [...shared].sort((a, b) => b - a));
    const other = c.session();
    await other('POST', '/api/onboarding', { name: 'Bea', interests: ['music'] });
    const theirs = (await other('GET', '/api/deck')).body.deck.map((x) => x.id);
    assert.notDeepEqual(theirs, all.deck.map((x) => x.id));
    // Asking again gives the same order, so nobody jumps around.
    assert.deepEqual((await c.call('GET', '/api/deck?limit=20')).body, top);
  } finally { c.close(); }
});

test('the chat list is short and right, and a long chat comes in pages', async () => {
  const c = await client();
  try {
    const match = await chat(c);
    await chat(c, 'soren');
    const add = c.db.prepare("INSERT INTO messages (match_id, sender, kind, text, meta, created_at) VALUES (?, 'character', 'text', ?, '{}', ?)");
    for (let i = 0; i < 120; i += 1) add.run(match.id, `line ${i} ${'x'.repeat(300)}`, Date.now() + i);
    const { body: { matches } } = await c.call('GET', '/api/matches');
    assert.deepEqual(matches.map((m) => m.character.id), ['juno', 'soren'], 'newest first');
    assert.equal(matches[0].unread, 121);
    assert.ok(matches[0].last.text.length <= 160);
    assert.equal(matches[0].character.bio, undefined);
    assert.ok(matches[0].level.name);

    const whole = await messagesOf(c, match);
    assert.equal(whole.length, 121);
    const { body: page } = await c.call('GET', `/api/chat/${match.id}/messages?limit=50`);
    assert.equal(page.more, true);
    assert.deepEqual(page.messages, whole.slice(-50));
    assert.ok(page.match.character.bio);
    const { body: older } = await c.call('GET', `/api/chat/${match.id}/messages?limit=100&before=${page.messages[0].id}`);
    assert.equal(older.more, false);
    assert.deepEqual([...older.messages, ...page.messages], whole);
  } finally { c.close(); }
});

test('one person cannot hold open endless live streams, and closing one frees its place', async () => {
  const c = await client();
  try {
    await c.call('POST', '/api/onboarding', { name: 'Ada', interests: [] });
    const streams = [];
    for (let i = 0; i < 7; i += 1) { const s = listen(c, c.call.cookie()); await s.ready; streams.push(s); await settle(10); }
    await settle();
    assert.deepEqual(streams.map((s) => s.ended), [true, false, false, false, false, false, false]);
    const res = await streams[6].ready;
    assert.equal(res.headers.get('content-encoding'), null, 'events are not held back to be compressed');
    streams.forEach((s) => s.close());
  } finally { c.close(); }
});

test('a rekindle that cannot be paid for changes nothing', async () => {
  const c = await client();
  try {
    const match = await chat(c);
    c.db.prepare('UPDATE matches SET ended = 1, score = 0 WHERE id = ?').run(match.id);
    c.db.prepare('UPDATE users SET gems = 1').run();
    assert.equal((await c.call('POST', `/api/chat/${match.id}/rekindle`)).status, 402);
    const row = c.db.prepare('SELECT ended, score FROM matches WHERE id = ?').get(match.id);
    assert.deepEqual({ ...row }, { ended: 1, score: 0 });
    assert.equal(c.db.prepare('SELECT gems FROM users').get().gems, 1);
  } finally { c.close(); }
});

test('the admin sees open reports, busiest characters first, and can delete a player completely', async () => {
  const c = await client();
  try {
    const match = await chat(c, 'soren');
    const said = (await messagesOf(c, match))[0];
    await c.call('POST', '/api/reports', { messageId: said.id, reason: 'other', note: 'odd' });
    const admin = c.session();
    await admin('POST', '/admin-api/login', { password: 'letmein' });
    const { body: o } = await admin('GET', '/admin-api/overview');
    assert.equal(o.openReports, 1);
    assert.equal(o.byCharacter[0].id, 'soren');
    assert.equal(o.byCharacter.length, CHARACTERS.length);
    const report = (await admin('GET', '/admin-api/reports')).body.reports[0];
    await admin('POST', `/admin-api/reports/${report.id}/resolve`);
    assert.equal((await admin('GET', '/admin-api/overview')).body.openReports, 0);
    const id = c.db.prepare('SELECT id FROM users WHERE name IS NOT NULL').get().id;
    assert.equal((await admin('DELETE', `/admin-api/users/${id}`)).status, 200);
    for (const t of ['messages', 'matches', 'swipes']) assert.equal(c.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0, t);
  } finally { c.close(); }
});

test('a notification uses the name people call them by', async () => {
  const sent = [];
  const c = await client({ push: { ios: { send: async (t, n) => { sent.push(n); return { ok: true }; } } } });
  try {
    const who = CHARACTERS.find((x) => x.callName && x.callName !== x.name.split(' ')[0]);
    await c.call('POST', '/api/onboarding', { name: 'Ada', interests: [] });
    await c.call('POST', '/api/push', { token: 'a'.repeat(64), platform: 'ios' });
    await c.call('POST', '/api/swipe', { characterId: who.id, like: true });
    await settle();
    assert.equal(sent[0].title, who.callName);
  } finally { c.close(); }
});

test('the website is served compressed and cached, and a missing file is missing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'));
  const script = `console.log(${JSON.stringify('hello '.repeat(500))})`;
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.mkdirSync(path.join(dir, 'people'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Wavelength</title>');
  fs.writeFileSync(path.join(dir, 'assets/app-1a2b.js'), script);
  fs.writeFileSync(path.join(dir, 'assets/app-1a2b.js.br'), zlib.brotliCompressSync(script));
  fs.writeFileSync(path.join(dir, 'assets/app-1a2b.js.gz'), zlib.gzipSync(script));
  fs.writeFileSync(path.join(dir, 'people/juno-1.webp'), 'pic');
  const c = await client({ staticDir: dir });
  const get = (url, headers = {}) => fetch(c.base + url, { headers });
  try {
    for (const [accept, encoding] of [['gzip, deflate, br', 'br'], ['gzip', 'gzip']]) {
      const js = await get('/assets/app-1a2b.js', { 'accept-encoding': accept });
      assert.equal(js.headers.get('content-encoding'), encoding);
      assert.match(js.headers.get('content-type'), /javascript/);
      assert.match(js.headers.get('cache-control'), /max-age=31536000, immutable/);
      assert.equal(js.headers.get('vary'), 'Accept-Encoding');
      assert.equal(await js.text(), script);
    }
    const plain = await get('/assets/app-1a2b.js', { 'accept-encoding': 'identity' });
    assert.equal(plain.headers.get('content-encoding'), null);
    assert.equal(await plain.text(), script);
    assert.match((await get('/people/juno-1.webp')).headers.get('cache-control'), /max-age=604800/);
    const page = await get('/some/page');
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cache-control'), 'no-cache');
    assert.match(await page.text(), /<title>Wavelength/);
    for (const gone of ['/assets/old-9z.js', '/people/nobody-1.webp', '/favicon.ico']) {
      const r = await get(gone);
      assert.equal(r.status, 404, gone);
      assert.doesNotMatch(await r.text(), /<title>/);
    }
    assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal((await get('/api/deck')).headers.get('cache-control'), null);
  } finally { c.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('API answers are compressed', async () => {
  const c = await client();
  try {
    const res = await fetch(`${c.base}/api/deck`, { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(res.headers.get('content-encoding'), 'gzip');
    assert.equal((await res.json()).deck.length, CHARACTERS.length);
  } finally { c.close(); }
});

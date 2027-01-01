import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { createApp, RULES } from './app.js';
import { openDb } from './db.js';
import { envAi } from './ai.js';
import { checkRelease } from '../scripts/check-release.mjs';

async function until(check, ms = 2000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) assert.fail('Timed out waiting for ' + check.toString());
    await wait(10);
  }
}

function fixture(t, ai = null, push = null) {
  const db = openDb(':memory:');
  const q = (sql) => db.prepare(sql);
  let app, server;
  function stop() {
    app?.close();
    server?.close();
    server?.closeAllConnections();
  }
  function restart(model = ai) {
    stop();
    app = createApp(db, { ai: model, pace: 0, adminPassword: 'local-fixture', push });
    server = app.listen(0);
  }
  restart();
  t.after(() => { stop(); db.close(); });
  function client(cookie = '') {
    return async (url, body, method = body ? 'POST' : 'GET') => {
      const res = await fetch('http://localhost:' + server.address().port + url, {
        method, headers: { cookie, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const value = res.headers.get('content-type')?.includes('application/json') ? await res.json() : { content: await res.text() };
      return { ...value, status: res.status, set, headers: res.headers };
    };
  }
  const idle = () => until(() => !q('SELECT 1 FROM pending_replies').get());
  async function player() {
    const call = client();
    const { me: start } = await call('/api/me');
    const { me } = await call('/api/onboarding', { name: 'Ada', adult: true, termsVersion: start.termsVersion,
      aiOk: !!ai, provider: start.provider, aiEpoch: start.aiEpoch });
    assert.ok(me.onboarded);
    const { match } = await call('/api/swipe', { characterId: 'juno', like: true });
    await idle();
    const send = (data) => call('/api/chat/' + match.id + '/send', { aiEpoch: me.aiEpoch, ...data });
    const row = () => q('SELECT * FROM matches WHERE id=?').get(match.id);
    return { call, send, me, row, id: match.id };
  }
  async function admin() {
    const call = client();
    assert.equal((await call('/admin-api/login', { password: 'local-fixture' })).status, 200);
    return call;
  }
  return { db, q, client, player, restart, idle, admin };
}

test('a visitor cannot play without accepting the current terms, and a stale session cannot delete or replace a player', async (t) => {
  const { client, q } = fixture(t);
  const call = client();
  const { me } = await call('/api/me');
  assert.equal(me.aiAvailable, false);
  assert.equal(me.voiceAvailable, false);
  assert.equal((await call('/api/deck')).status, 403);
  assert.equal((await call('/api/onboarding', { name: 'Ada' })).status, 400);
  assert.equal((await call('/api/onboarding', { name: 'Ada', adult: true, termsVersion: 'old' })).status, 400);
  const accept = { name: 'Ada', adult: true, termsVersion: me.termsVersion };
  assert.equal((await call('/api/onboarding', { ...accept, aiOk: true, aiEpoch: me.aiEpoch })).status, 409);
  assert.ok((await call('/api/onboarding', accept)).me.onboarded);
  assert.ok(q('SELECT adult_confirmed_at FROM users').get().adult_confirmed_at);
  assert.equal((await call('/api/me', { playerId: 'prior-player' }, 'DELETE')).status, 409);
  const stale = client('wl_uid=' + 'a'.repeat(32));
  for (const res of [await stale('/api/me'), await stale('/api/me', { playerId: me.playerId }, 'DELETE'),
    await stale('/api/profile'), await client()('/api/profile')]) {
    assert.equal(res.status, 401);
    assert.equal(res.set, null);
  }
  assert.equal(q('SELECT COUNT(*) n FROM users').get().n, 1);
  assert.equal((await stale('/api/session/new', { confirm: true })).status, 200);
  assert.notEqual((await stale('/api/me')).me.playerId, me.playerId);
});

test('stale settings and queued messages cannot cross opt-in periods or provider changes', async (t) => {
  const calls = [];
  const ai = { provider: 'https://first.invalid', reply: async (_, history) => { calls.push(history); return null; } };
  const { player, idle, restart } = fixture(t, ai);
  const { call, me, send } = await player();
  const change = (aiOk, aiEpoch, provider = ai.provider) => call('/api/settings', { aiOk, aiEpoch, provider });
  const off = (await change(false, me.aiEpoch)).me;
  assert.equal((await change(true, me.aiEpoch)).status, 409);
  assert.equal((await change(true, off.aiEpoch, 'https://other.invalid')).status, 409);
  const on = (await change(true, off.aiEpoch)).me;
  for (const aiEpoch of [undefined, null, me.aiEpoch]) {
    assert.equal((await send({ text: 'older draft ' + aiEpoch, aiEpoch })).status, 200);
    await idle();
  }
  assert.equal(calls.length, 0);
  await send({ text: 'fresh', aiEpoch: on.aiEpoch });
  await idle();
  assert.deepEqual(calls[0].map((m) => m.text), ['fresh']);
  restart({ ...ai, provider: 'https://second.invalid' });
  const current = (await call('/api/profile')).me;
  assert.equal(current.provider, 'https://second.invalid');
  assert.equal(current.aiOk, false);
  assert.ok(current.aiEpoch > on.aiEpoch);
});

test('portrait reads and speech socket opens check consent at the last moment', async (t) => {
  for (const key of ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_TTS_MODEL']) {
    const old = process.env[key];
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }
  process.env.OPENAI_API_KEY = 'test';
  process.env.OPENAI_BASE_URL = 'https://first.invalid';
  process.env.OPENAI_TTS_MODEL = 'realtime';
  const ai = envAi();
  assert.equal(ai.provider, 'https://first.invalid');
  let epoch = 1, sent = 0, socket;
  const allowed = () => epoch === 1;
  const picture = Promise.withResolvers();
  t.mock.method(fs.promises, 'readFile', () => picture.promise);
  t.mock.method(globalThis, 'fetch', async () => { sent++; throw Error('Unexpected request'); });
  const WS = globalThis.WebSocket;
  t.after(() => { globalThis.WebSocket = WS; });
  globalThis.WebSocket = class extends EventTarget {
    constructor() { super(); socket = this; }
    close() {}
    send() { sent++; }
  };
  const image = ai.picture('juno', 'a picnic', allowed);
  const speech = ai.speak('juno', 'hello', allowed);
  epoch = 3;
  picture.resolve(Buffer.from('portrait'));
  socket.dispatchEvent(new Event('open'));
  assert.deepEqual(await Promise.all([image, speech]), [null, null]);
  assert.equal(sent, 0);
});

test('urgent text works in an ended chat at zero energy, without model calls or progress', async (t) => {
  let calls = 0;
  const { db, q, player, idle } = fixture(t, { reply: async () => { calls++; } });
  const { row, send } = await player();
  db.exec('UPDATE users SET energy=0; UPDATE matches SET ended=1');
  for (const text of ['I might hurt myself tonight', 'I’m thinking of hurting myself', 'I hear you', 'thanks', 'okay']) {
    assert.equal((await send({ text })).status, 200);
    await idle();
  }
  assert.equal(calls, 0);
  assert.equal(row().ended, 1);
  assert.equal(JSON.parse(row().state).userCount || 0, 0);
  assert.equal(q('SELECT energy FROM users').get().energy, 0);
  assert.ok(q("SELECT 1 FROM messages WHERE text LIKE '%988%'").get());
  assert.equal((await send({ text: 'a regular message' })).status, 409);
});

test('refill faults and stale refill, reconnection and date quotes leave both balances intact', async (t) => {
  const { player, db, q } = fixture(t);
  const { call, id } = await player();
  db.exec('UPDATE users SET energy=5; UPDATE matches SET score=70');
  const wallet = () => q('SELECT gems, energy FROM users').get();
  const before = wallet();
  assert.equal((await call('/api/energy/refill', { cost: 1 })).status, 409);
  assert.equal((await call('/api/date/' + id + '/start', { idx: 1, completed: 0, cost: 1, energy: RULES.dateEnergy })).status, 409);
  db.exec("UPDATE matches SET ended=1; CREATE TRIGGER reject_refill BEFORE UPDATE OF energy ON users BEGIN SELECT RAISE(ABORT, 'forced'); END");
  assert.equal((await call('/api/chat/' + id + '/rekindle', { cost: 0 })).status, 409);
  assert.equal((await call('/api/energy/refill', { cost: RULES.refillCost })).status, 500);
  assert.deepEqual(wallet(), before);
});

test('a delayed write failure retries the reply and preserves one spend', async (t) => {
  const { db, player, q, idle } = fixture(t);
  const { send } = await player();
  db.exec("CREATE TRIGGER reject_reply BEFORE INSERT ON messages WHEN NEW.sender='character' BEGIN SELECT RAISE(ABORT, 'forced'); END");
  const body = { text: 'hello again', requestId: '0123456789abcdef' };
  const { message } = await send(body);
  await wait(70);
  assert.ok(q('SELECT 1 FROM pending_replies').get());
  db.exec('DROP TRIGGER reject_reply');
  await idle();
  assert.equal(q("SELECT COUNT(*) n FROM messages WHERE sender='character' AND id>?").get(message.id).n, 1);
  assert.equal((await send(body)).replayed, true);
  assert.equal(q('SELECT energy FROM users').get().energy, RULES.maxEnergy - 1);
});

test('a restart during speech uses the saved text and never repeats a paid request', async (t) => {
  const job = Promise.withResolvers();
  let calls = 0;
  const ai = { transcribe: async () => 'hello', reply: async () => ({ text: 'a spoken reply' }),
    speak: async () => { calls++; return job.promise; } };
  const { player, restart, q, idle } = fixture(t, ai);
  const { send } = await player();
  assert.equal((await send({ voice: 'data:audio/webm;base64,YQ==' })).status, 200);
  await until(() => calls > 0);
  restart();
  job.resolve({ mime: 'audio/mpeg', data: Buffer.from('late') });
  await idle();
  assert.equal(calls, 1);
  assert.equal(q("SELECT COUNT(*) n FROM messages WHERE kind='text' AND text='a spoken reply'").get().n, 1);
  assert.equal(q('SELECT COUNT(*) n FROM media').get().n, 1);
});

test('repeated captions earn neither points nor turns and a choice cannot answer a later prompt', async (t) => {
  const { player, idle, q } = fixture(t, { reply: async () => ({ text: 'nice', mood: 3 }) });
  const { call, id, send, row } = await player();
  const image = 'data:image/jpeg;base64,YQ==';
  const text = 'something interesting here';
  await send({ text, image });
  await idle();
  const score = row().score;
  for (const extra of [{ image }, {}]) {
    assert.equal((await send({ text, ...extra })).status, 200);
    await idle();
    assert.equal(row().score, score);
    assert.equal(JSON.parse(row().state).userCount, 1);
  }
  const prompts = [];
  for (let i = 2; i <= 6; i++) {
    await send({ text: 'a fresh thought ' + i });
    await idle();
    if (i % 3 === 0) {
      const { messages } = await call('/api/chat/' + id + '/messages');
      prompts.push(messages.at(-1).meta.choices[0].id);
    }
  }
  const energy = () => q('SELECT energy FROM users').get().energy;
  const before = energy();
  assert.notEqual(prompts[0], prompts[1]);
  assert.equal((await send({ choiceId: prompts[0] })).status, 409);
  assert.equal(energy(), before);
  assert.equal((await send({ choiceId: prompts[1] })).status, 200);
  await idle();
  const card = q("SELECT id,meta FROM messages WHERE kind='postcard'").get();
  const cost = JSON.parse(card.meta).cost;
  assert.equal((await call('/api/messages/' + card.id + '/unlock', { cost: cost + 1 })).status, 409);
  assert.equal((await call('/api/messages/' + card.id + '/unlock', { cost })).status, 200);
});

test('dates pause on ending and a first completion survives an overlapping reply and restart exactly once', async (t) => {
  const job = Promise.withResolvers();
  const { db, player, admin, idle, restart, q } = fixture(t, { reply: () => job.promise });
  const { call, id, send, row } = await player();
  const mod = await admin();
  await mod('/admin-api/offers', { title: 'Date night', trigger: 'date', code: 'DATE', kind: 'coupon' });
  db.exec('UPDATE matches SET score=70');
  const path = '/api/date/' + id;
  const choose = (scene) => call(path + '/choose', { choiceId: scene.choices[0].id });
  let { date } = await call(path + '/start', { idx: 0, completed: 0, cost: 0, energy: RULES.dateEnergy });
  db.exec('UPDATE matches SET ended=1');
  assert.equal((await choose(date.scene)).status, 409);
  assert.equal((await call(path + '/start', { resume: true })).status, 409);
  assert.equal(row().score, 70);
  db.exec('UPDATE matches SET ended=0');
  assert.equal((await call(path + '/start', { resume: true })).date.sceneIndex, 0);
  assert.equal((await send({ text: 'what a great evening' })).status, 200);
  while (!date.finished) date = (await choose(date.scene)).date;
  const waiting = q('SELECT messages FROM date_followups').get();
  const followup = JSON.parse(waiting.messages)[0].text;
  restart();
  job.resolve(null);
  await idle();
  assert.equal(q('SELECT COUNT(*) n FROM messages WHERE text=?').get(followup).n, 1);
  assert.equal(q('SELECT COUNT(*) n FROM date_followups').get().n, 0);
  assert.equal((await call('/api/gifts')).gifts[0].code, 'DATE');
  await call('/api/reset', {});
  assert.equal((await call('/api/gifts')).gifts[0].code, 'DATE');
});

test('legacy cards, orphan grants and unknown types stay reserved after an edit', async (t) => {
  const { db, restart, admin } = fixture(t);
  db.exec("INSERT INTO offers(kind,title,code,created_at) VALUES('coupon','Changed','USED',1),('gift_card','Old','CARD',1);" +
    "INSERT INTO offer_grants(offer_id,user_id,at,code) VALUES(1,'prior',1,'USED'),(20,'prior',1,'ORPHAN')");
  restart();
  const mod = await admin();
  for (const code of ['used', 'Card', 'ORPHAN']) {
    assert.equal((await mod('/admin-api/offers', { kind: 'coupon', title: 'Shared', code })).status, 400);
  }
  assert.equal((await mod('/admin-api/offers', { kind: 'coupon', title: 'Shared', code: 'NEW' })).status, 200);
});

test('a revised offer is cancelled and a negative model response earns no warm gift', async (t) => {
  const job = Promise.withResolvers();
  let mood = 3;
  const requests = [];
  const { player, admin, db, idle, q } = fixture(t, {
    reply: async (_, __, options) => {
      requests.push(options);
      await job.promise;
      return { text: 'reply', mood };
    },
  });
  const { send } = await player();
  const mod = await admin();
  db.exec('UPDATE matches SET score=60');
  const { offer } = await mod('/admin-api/offers', { title: 'Tea', trigger: 'ask', kind: 'coupon', code: 'TEA' });
  await send({ text: 'any coupons?' });
  await mod('/admin-api/offers/' + offer.id, { ...offer, trigger: 'chat', code: 'COFFEE', value: '$2' }, 'PUT');
  job.resolve();
  await idle();
  assert.equal(q('SELECT COUNT(*) n FROM offer_grants').get().n, 0);
  mood = -2;
  await send({ text: 'I like your style' });
  await idle();
  assert.equal(requests.length, 2);
  assert.ok(requests.every((options) => options.offer === undefined));
  assert.equal(q('SELECT COUNT(*) n FROM offer_grants').get().n, 0);
});

test('only a signed-in moderator can inspect the exact open report attachment', async (t) => {
  const { player, admin, q, client } = fixture(t);
  const { call, me, id } = await player();
  const mod = await admin();
  for (const [kind, mime] of [['image', 'image/png'], ['voice', 'audio/wav']]) {
    q('INSERT INTO media VALUES (?,?,?,?,1)').run(kind, me.playerId, mime, Buffer.from('fixture-' + kind));
    const messageId = Number(q("INSERT INTO messages(match_id,sender,kind,text,meta,created_at) VALUES(?,'character',?,'',?,1)")
      .run(id, kind, JSON.stringify({ media: kind })).lastInsertRowid);
    for (let i = 0; i < 9; i++) q("INSERT INTO messages(match_id,sender,kind,text,created_at) VALUES(?,'character','text','later',2)").run(id);
    assert.equal((await call('/api/reports', { reason: 'other', messageId })).status, 200);
    const [report] = (await mod('/admin-api/reports')).reports;
    const path = '/admin-api/reports/' + report.id;
    assert.equal(report.evidence, kind);
    assert.equal((await client()(path + '/media')).status, 401);
    const evidence = await mod(path + '/media');
    assert.equal(evidence.content, 'fixture-' + kind);
    assert.match(evidence.headers.get('cache-control'), /no-store/);
    if (kind === 'image') await mod(path + '/resolve', {});
    else await call('/api/reset', {});
    assert.equal((await mod(path + '/media')).status, 404);
  }
});

test('signing checks require both origin settings before parsing URLs', async () => {
  for (const value of [undefined, '', ' \t ']) {
    await assert.rejects(checkRelease({ VITE_API_BASE: value, RELEASE_API_ORIGIN: 'not a URL' }, assert.fail),
      /Set VITE_API_BASE to the public HTTPS origin/);
    await assert.rejects(checkRelease({ VITE_API_BASE: 'not a URL', RELEASE_API_ORIGIN: value }, assert.fail),
      /Set RELEASE_API_ORIGIN to the approved public HTTPS origin/);
  }
});

test('signing checks require the approved HTTPS service and reject redirects and generic JSON', async () => {
  const base = 'https://wavelength.fixture.org';
  const env = { VITE_API_BASE: base, RELEASE_API_ORIGIN: base };
  for (const url of ['https://192.168.1.10', 'https://bad.invalid', 'http://localhost', 'https://[::1]', base + '/api', base + '?q=1']) {
    await assert.rejects(checkRelease({ VITE_API_BASE: url, RELEASE_API_ORIGIN: url }, assert.fail), /public HTTPS/);
  }
  await assert.rejects(checkRelease({ ...env, RELEASE_API_ORIGIN: 'https://other.fixture.org' }, assert.fail), /approved/);
  await assert.rejects(checkRelease(env, async () => Response.json({ ok: true })), /expected/);
  await checkRelease(env, async (url, options) => {
    assert.equal(url, base + '/healthz');
    assert.equal(options.redirect, 'error');
    return Response.json({ ok: true }, { headers: { 'x-wavelength-service': 'api-v1' } });
  });
});

test('an ongoing database fault refunds the send after the retry limit and releases the chat', async (t) => {
  const { db, player, q } = fixture(t);
  const { send, me } = await player();
  db.exec("CREATE TRIGGER reject_reply BEFORE INSERT ON messages WHEN NEW.sender='character' BEGIN SELECT RAISE(ABORT, 'forced'); END");
  assert.equal((await send({ text: 'hi' })).wallet.energy, me.wallet.energy - 1);
  await until(() => q("SELECT 1 FROM messages WHERE sender='system' AND text LIKE '%energy has been returned%'").get(), 7000);
  assert.equal(q('SELECT energy FROM users').get().energy, me.wallet.energy);
  db.exec('DROP TRIGGER reject_reply');
  assert.equal((await send({ text: 'later' })).status, 200);
});

test('two simultaneous requests for the last code produce one card and no advance promises', async (t) => {
  const job = Promise.withResolvers();
  const requests = [];
  const { player, admin, db, q, idle } = fixture(t, {
    reply: async (_, __, options) => { requests.push(options); await job.promise; return { text: 'hi', mood: 2 }; },
  });
  const first = await player();
  const second = await player();
  const mod = await admin();
  db.exec('UPDATE matches SET score=60');
  db.exec('UPDATE users SET created_at=created_at-86400001');
  await mod('/admin-api/offers', { kind: 'gift_card', title: 'Coffee', codes: 'LAST', trigger: 'ask' });
  await Promise.all([first, second].map((p) => p.send({ text: 'any gift cards?' })));
  job.resolve();
  await idle();
  assert.equal(requests.length, 2);
  assert.ok(requests.every((options) => options.offer === undefined));
  assert.equal(q("SELECT COUNT(*) n FROM messages WHERE kind='offer'").get().n, 1);
  assert.equal(q("SELECT COUNT(*) n FROM offer_grants WHERE code='LAST'").get().n, 1);
});

test('confirmed shared coupons remain reusable after reset and restart', async (t) => {
  const { player, admin, db, q, idle, restart } = fixture(t);
  const mod = await admin();
  await mod('/admin-api/offers', { kind: 'coupon', title: 'Shared', code: 'SHARED', trigger: 'ask' });
  for (let i = 0; i < 2; i++) {
    const { call, send } = await player();
    db.exec('UPDATE matches SET score=60');
    await send({ text: 'have a coupon?' });
    await idle();
    await call('/api/reset', {});
    restart();
  }
  assert.equal(q("SELECT COUNT(*) n FROM offer_grants WHERE code='SHARED'").get().n, 2);
});

test('a temporary provider outage preserves consent until the provider actually changes', async (t) => {
  const ai = { provider: 'First', reply: async () => null };
  const { player, restart } = fixture(t, ai);
  const { call, me } = await player();
  restart(null);
  const offline = (await call('/api/me')).me;
  assert.equal(offline.aiAvailable, false);
  assert.equal(offline.aiEpoch, me.aiEpoch);
  restart(ai);
  const restored = (await call('/api/me')).me;
  assert.equal(restored.aiOk, true);
  assert.equal(restored.aiEpoch, me.aiEpoch);
  restart({ ...ai, provider: 'Second' });
  assert.equal((await call('/api/me')).me.aiOk, false);
});

test('recorders with quoted or spaced codec parameters pass only the audio format to transcription', async (t) => {
  const types = [];
  const { player, idle } = fixture(t, {
    transcribe: async (mime) => { types.push(mime); return 'a hello ' + types.length; },
    reply: async () => null,
  });
  const { send } = await player();
  for (const type of ['audio/webm; codecs=opus', 'audio/ogg; codecs="opus"', 'audio/mp4; codecs="mp4a.40.2"']) {
    assert.equal((await send({ voice: 'data:' + type + ';base64,YQ==' })).status, 200);
    await idle();
  }
  assert.deepEqual(types, ['audio/webm', 'audio/ogg', 'audio/mp4']);
  for (const type of ['video/mp4', 'audio/mpeg; codecs="bad', 'audio/mp4; other=evil']) {
    assert.equal((await send({ voice: 'data:' + type + ';base64,YQ==' })).status, 400);
  }
});

test('an underage disclosure stops scripted play until review and fresh onboarding', async (t) => {
  const { player, admin, q, restart } = fixture(t);
  const { call, me, send, id } = await player();
  q('UPDATE users SET energy=0').run();
  const held = await send({ text: 'I am 15 years old', image: 'data:image/png;base64,YQ==' });
  assert.equal(held.status, 403);
  assert.equal(held.ageHold, true);
  restart();
  const current = (await call('/api/me')).me;
  assert.ok(current.ageHold && !current.onboarded && !current.aiOk);
  assert.equal((await call('/api/deck')).status, 403);
  assert.equal((await call('/api/date/' + id + '/start', {})).status, 403);
  assert.equal(q("SELECT count(*) n FROM messages WHERE sender='user'").get().n, 0);
  const accept = { name: 'Ada', termsVersion: me.termsVersion, adult: true };
  assert.equal((await call('/api/onboarding', accept)).status, 403);
  const mod = await admin();
  const path = '/admin-api/users/' + me.playerId + '/confirm-adult';
  assert.equal((await mod(path, {})).status, 400);
  assert.equal((await mod(path, { verified: true })).status, 200);
  assert.equal((await call('/api/deck')).status, 403);
  assert.ok((await call('/api/onboarding', accept)).me.onboarded);
});

test('a voice age disclosure stops before model chat and still permits deletion', async (t) => {
  let calls = 0;
  const { player } = fixture(t, { transcribe: async () => 'I’m sixteen.', reply: async () => { calls++; } });
  const { send, call, me } = await player();
  assert.equal((await send({ voice: 'data:audio/webm;base64,YQ==' })).ageHold, true);
  assert.equal(calls, 0);
  assert.ok((await call('/api/me', { playerId: me.playerId }, 'DELETE')).ok);
});

test('a card needs an established account and a free network slot, even after deletion and restart', async (t) => {
  const { player, admin, db, q, idle, restart } = fixture(t);
  const mod = await admin();
  const { offer } = await mod('/admin-api/offers', { kind: 'gift_card', title: 'Coffee', codes: 'ONE,TWO', trigger: 'ask' });
  assert.ok(offer);
  const a = await player();
  db.exec('UPDATE matches SET score=60');
  const ask = async (p, text) => {
    assert.equal((await p.send({ text })).status, 200);
    await idle();
    return q('SELECT count(*) n FROM offer_grants').get().n;
  };
  assert.equal(await ask(a, 'a gift card please'), 0);
  db.exec('UPDATE users SET created_at=created_at-86400001');
  assert.equal(await ask(a, 'have you got a gift card?'), 1);
  const gift = (await a.call('/api/gifts')).gifts[0];
  assert.equal(gift.network, undefined);
  assert.match(q('SELECT digest FROM gift_networks').get().digest, /^[0-9a-f]{64}$/);
  assert.ok((await a.call('/api/me', { playerId: a.me.playerId }, 'DELETE')).ok);
  restart();
  const b = await player();
  db.exec('UPDATE matches SET score=60; UPDATE users SET created_at=created_at-86400001');
  assert.equal(await ask(b, 'a gift card please'), 1);
  db.exec('UPDATE gift_networks SET at=at-86400001');
  assert.equal(await ask(b, 'do you have any gift cards today?'), 2);
});

test('the player sees only the issuer date and the original sender survives a reset', async (t) => {
  const { player, admin, db, idle } = fixture(t);
  const mod = await admin();
  assert.ok((await mod('/admin-api/offers')).levels.every((l) => l.level >= RULES.giftMinLevel));
  const fields = { title: 'Coffee', code: 'BREW', trigger: 'ask', expiresAt: Date.now() + 86400000, minLevel: 0 };
  assert.equal((await mod('/admin-api/offers', { ...fields, redeemBy: '2099-02-31' })).status, 400);
  const { offer } = await mod('/admin-api/offers', { ...fields, redeemBy: '2099-05-14' });
  assert.equal(offer.minLevel, RULES.giftMinLevel);
  const p = await player();
  db.exec('UPDATE matches SET score=60');
  await p.send({ text: 'do you have a deal?' });
  await idle();
  await p.call('/api/reset', {});
  await mod('/admin-api/offers/' + offer.id, { ...offer, redeemBy: '2099-12-31' }, 'PUT');
  const { gifts } = await p.call('/api/gifts');
  assert.equal(gifts[0].redeemBy, '2099-05-14');
  assert.equal(gifts[0].expiresAt, undefined);
  assert.equal((await mod('/admin-api/offers/' + offer.id + '/grants')).grants[0].characterId, 'juno');
});

test('moderators can locate the oldest player beyond the old 500-row limit', async (t) => {
  const { player, admin, q } = fixture(t);
  const { me } = await player();
  const mod = await admin();
  const insert = q("INSERT INTO users(id,name,energy,energy_at,gems,created_at) VALUES(?,'Sam',1,1,1,?)");
  for (let i = 0; i < 600; i++) insert.run('visitor-' + i, Date.now() + 100 + i);
  const last = await mod('/admin-api/users?page=13');
  assert.equal(last.total, 601);
  assert.equal(last.users[0].id, me.playerId);
  for (const query of [me.playerId, 'ada']) {
    const page = await mod('/admin-api/users?q=' + query);
    assert.deepEqual(page.users.map((u) => u.id), [me.playerId]);
  }
});

test('the opener and all three support follow-ups use neutral push previews', async (t) => {
  const sent = [];
  const push = { ios: { send: async (_, payload) => { sent.push(payload); return { ok: true }; } } };
  const { player, idle, restart } = fixture(t, null, push);
  const { call, send } = await player();
  await call('/api/push', { token: 'a'.repeat(64), platform: 'ios' });
  for (const text of ['I wish I was dead', 'thank you', 'I called', 'someone is here']) {
    restart(); // reset the push rate limit between turns
    assert.equal((await send({ text })).status, 200);
    await idle();
  }
  assert.deepEqual(sent.map((p) => p.body), Array(4).fill('You have a new message.'));
});

import test from 'node:test';
import { playerClient } from './test-player.js';
import assert from 'node:assert/strict';
import { openDb } from './db.js';
import { createApp, RULES } from './app.js';
import { asksOffer } from './admin.js';

async function client(ai = null) {
  const db = openDb(':memory:');
  const app = createApp(db, { pace: 0, ai, adminPassword: 'letmein' });
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  app.set('trust proxy', 1);
  const session = (ip = '192.0.2.1') => {
    let cookie = '';
    return playerClient(async (method, url, body) => {
      const res = await fetch(base + url, {
        method, headers: { 'Content-Type': 'application/json', cookie, 'X-Forwarded-For': ip }, body: body ? JSON.stringify(body) : undefined,
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: res.status, headers: res.headers, body: await res.json().catch(() => ({})) };
    });
  };
  return { session, db, close: () => { app.close(); server.close(); server.closeAllConnections(); } };
}
const settle = () => new Promise((r) => setTimeout(r, 60));

async function closeMatch(call, db, characterId) {
  await call('POST', '/api/onboarding', { name: 'Ada', interests: [], aiOk: true });
  const { match } = (await call('POST', '/api/swipe', { characterId, like: true })).body;
  await settle();
  db.prepare('UPDATE matches SET score = 70 WHERE id = ?').run(match.id);
  db.prepare('UPDATE users SET created_at=created_at-86400001 WHERE id=(SELECT user_id FROM matches WHERE id=?)').run(match.id);
  return match;
}

test('asking for a deal counts, but "deal with" does not', () => {
  assert.ok(asksOffer('got any deals for me?'));
  assert.ok(asksOffer('do you have a coupon'));
  assert.ok(asksOffer('do you have a good deal?'));
  assert.ok(!asksOffer("it's a deal"));
  for (const text of ['that was a good deal', 'We have a deal', 'You have a deal!', 'Do we have a deal?',
    'I got a deal on tickets', 'we got a good deal today']) assert.ok(!asksOffer(text), text);
  for (const text of ['any deals for cake?', 'Got a deal?', 'Have you got a good deal for me?',
    'Can I get a deal?', 'Hey, do you have any deals?']) assert.ok(asksOffer(text), text);
  assert.ok(!asksOffer("I can't deal with this week"));
});

test('pooled offers give each person their own code, and copies are counted', async () => {
  const { session, db, close } = await client();
  try {
    const admin = session();
    await admin('POST', '/admin-api/login', { password: 'letmein' });
    const offer = (await admin('POST', '/admin-api/offers', { kind: 'gift_card', title: 'Coffee', codes: 'GC-1\nGC-2', trigger: 'ask' })).body.offer;
    assert.equal(offer.pool, 2);
    assert.equal(offer.poolLeft, 2);
    // Editing a pooled offer without a shared code still works.
    assert.equal((await admin('PUT', `/admin-api/offers/${offer.id}`, { ...offer, active: true })).status, 200);

    const got = [];
    for (let i = 0; i < 3; i += 1) {
      const call = session(`192.0.2.${i+1}`);
      const match = await closeMatch(call, db, 'soren');
      await call('POST', `/api/chat/${match.id}/send`, { text: 'any gift card for me?' });
      await settle();
      const offers = (await call('GET', `/api/chat/${match.id}/messages`)).body.messages.filter((m) => m.kind === 'offer');
      got.push(offers[0]?.meta.code || null);
      if (offers[0]) assert.equal((await call('POST', `/api/messages/${offers[0].id}/copied`, {})).status, 200);
    }
    assert.deepEqual(got.slice(0, 2).sort(), ['GC-1', 'GC-2']);
    // The pool is empty, so the third person gets nothing rather than a used code.
    assert.equal(got[2], null);
    const row = (await admin('GET', '/admin-api/offers')).body.offers[0];
    assert.equal(row.poolLeft, 0);
    assert.equal(row.copied, 2);
    assert.equal((await admin('GET', '/admin-api/overview')).body.offersCopied, 2);
  } finally { close(); }
});

test('model replies stop at the daily budget, then fall back to scripted lines', async () => {
  let calls = 0;
  const ai = { reply: async () => { calls += 1; return { text: 'model line', photo: null, mood: 2 }; } };
  const { session, db, close } = await client(ai);
  const before = RULES.aiPerUserPerDay;
  RULES.aiPerUserPerDay = 1;
  try {
    const call = session();
    await call('POST', '/api/onboarding', { name: 'Ada', interests: [], aiOk: true });
    const { match } = (await call('POST', '/api/swipe', { characterId: 'juno', like: true })).body;
    await settle();
    await call('POST', `/api/chat/${match.id}/send`, { text: 'tell me about your week' });
    await settle();
    // The model's mood sets the score change.
    assert.equal(db.prepare('SELECT score FROM matches WHERE id = ?').get(match.id).score, 12);
    await call('POST', `/api/chat/${match.id}/send`, { text: 'and the weekend after that' });
    await settle();
    assert.equal(calls, 1);
    const said = (await call('GET', `/api/chat/${match.id}/messages`)).body.messages.filter((m) => m.sender === 'character');
    assert.equal(said.filter((m) => m.text === 'model line').length, 1);
    assert.ok(said.length >= 3);
  } finally { RULES.aiPerUserPerDay = before; close(); }
});

test('a reply that throws falls back to the script and leaves the chat open', async () => {
  const ai = { reply: async () => { throw new Error('boom'); } };
  const { session, close } = await client(ai);
  try {
    const call = session();
    await call('POST', '/api/onboarding', { name: 'Ada', interests: [], aiOk: true });
    const { match } = (await call('POST', '/api/swipe', { characterId: 'juno', like: true })).body;
    await settle();
    await call('POST', `/api/chat/${match.id}/send`, { text: 'hello there' });
    await settle();
    assert.equal((await call('POST', `/api/chat/${match.id}/send`, { text: 'still there?' })).status, 200);
  } finally { close(); }
});

test('one network cannot start unlimited new players, and responses carry security headers', async () => {
  const { session, close } = await client();
  const before = RULES.newUsersPerHour;
  RULES.newUsersPerHour = 2;
  try {
    const a = await session()('GET', '/api/me');
    assert.equal(a.headers.get('x-frame-options'), 'DENY');
    assert.equal(a.headers.get('x-powered-by'), null);
    await session()('GET', '/api/me');
    assert.equal((await session()('GET', '/api/me')).status, 429);
  } finally { RULES.newUsersPerHour = before; close(); }
});

test('gift cards require a pool and cannot recycle a reserved code', async () => {
  const { session, db, close } = await client();
  try {
    const admin = session();
    await admin('POST', '/admin-api/login', { password: 'letmein' });
    const offer = { kind: 'gift_card', title: 'Coffee', trigger: 'ask' };
    const create = (fields) => admin('POST', '/admin-api/offers', { ...offer, ...fields });
    assert.equal((await create({ code: 'SHARED' })).status, 400);
    const first = await create({ codes: 'UNIQUE' });
    assert.equal(first.status, 200);
    assert.equal((await create({ codes: 'FRESH\nunique' })).status, 400);
    assert.equal((await create({ kind: 'coupon', code: 'UNIQUE' })).status, 400);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM offers').get().n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM offer_codes').get().n, 1);

    const call = session();
    const m = await closeMatch(call, db, 'soren');
    await call('POST', `/api/chat/${m.id}/send`, { text: 'gift card please' });
    await settle();
    assert.equal(db.prepare('SELECT code FROM offer_grants').get().code, 'UNIQUE');
    await call('DELETE', '/api/me');
    await admin('DELETE', '/admin-api/offers/' + first.body.offer.id);
    assert.equal((await create({ codes: 'UNIQUE' })).status, 400);
    assert.equal((await create({ kind: 'coupon', code: 'SHARED' })).status, 200);
  } finally { close(); }
});

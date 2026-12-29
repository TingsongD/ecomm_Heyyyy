import test from 'node:test';
import { playerClient } from './test-player.js';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { signJwt, fcmSender } from './push.js';

const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

/** A client that signs in like the apps do: a token header and an app origin, no cookie. */
async function appClient({ ai = null, push = null } = {}) {
  const db = openDb(':memory:');
  const app = createApp(db, { pace: 0, ai, push, adminPassword: 'letmein' });
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  let token = '';
  const call = playerClient(async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: 'capacitor://localhost', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const t = res.headers.get('x-wl-token');
    if (t) token = t;
    return { status: res.status, headers: res.headers, body: await res.json().catch(() => ({})) };
  });
  return { call, db, base, token: () => token, close: () => { server.close(); server.closeAllConnections(); } };
}

async function startChat(c, body = {}) {
  await c.call('POST', '/api/onboarding', { name: 'Kai', interests: [], ...body });
  const { body: { match } } = await c.call('POST', '/api/swipe', { characterId: 'juno', like: true });
  await settle();
  return match;
}

test('the apps sign in with a token header, and only app origins get CORS', async () => {
  const c = await appClient();
  try {
    const pre = await fetch(`${c.base}/api/me`, { method: 'OPTIONS', headers: { Origin: 'capacitor://localhost', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'capacitor://localhost');
    assert.match(pre.headers.get('access-control-allow-headers'), /Authorization/);
    const other = await fetch(`${c.base}/api/me`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(other.headers.get('access-control-allow-origin'), null);

    const first = await c.call('GET', '/api/me');
    assert.match(c.token(), /^[a-f0-9]{32}$/);
    assert.equal(first.headers.get('access-control-expose-headers'), 'X-WL-Token');
    await c.call('POST', '/api/onboarding', { name: 'Kai', interests: [] });
    const again = await c.call('GET', '/api/me');
    assert.equal(again.body.me.name, 'Kai', 'the same person on the next call');
    assert.equal(again.headers.get('x-wl-token'), null, 'no new token once signed in');
    // Stale credentials must never replace a working profile.
    const stranger = await c.call('GET', '/api/me', undefined, { Authorization: `Bearer ${'0'.repeat(32)}` });
    assert.equal(stranger.status, 401);
    assert.equal(stranger.headers.get('x-wl-token'), null);
  } finally { c.close(); }
});

test('deleting my data removes the person and everything they made', async () => {
  const c = await appClient();
  try {
    const match = await startChat(c);
    await c.call('POST', `/api/chat/${match.id}/send`, { text: 'hello there' });
    await settle();
    const { id } = c.db.prepare('SELECT id FROM users').get();
    assert.notEqual(id, c.token());
    c.db.prepare('INSERT INTO picture_log (user_id, at) VALUES (?, ?)').run(id, Date.now());
    c.db.prepare('INSERT INTO offer_codes (offer_id, code, user_id, at) VALUES (1, ?, ?, ?)').run('ONCE-ONLY', id, Date.now());
    assert.equal((await c.call('DELETE', '/api/me')).status, 200);
    assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').get(id).n, 0);
    assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 0);
    assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM matches').get().n, 0);
    assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM swipes').get().n, 0);
    // The day's picture count stays, under an id that is no one's.
    const left = c.db.prepare('SELECT user_id FROM picture_log').all();
    assert.equal(left.length, 1);
    assert.notEqual(left[0].user_id, id);
    // A code they were given is not handed to someone else.
    const code = c.db.prepare("SELECT user_id FROM offer_codes WHERE code = 'ONCE-ONLY'").get();
    assert.ok(code.user_id && code.user_id !== id);
  } finally { c.close(); }
});

test('a reply can be reported, but only my own characters’ messages', async () => {
  const c = await appClient();
  const other = await appClient();
  try {
    const match = await startChat(c);
    const { body: { messages } } = await c.call('GET', `/api/chat/${match.id}/messages`);
    const theirs = messages.find((m) => m.sender === 'character');
    assert.equal((await c.call('POST', '/api/reports', { messageId: theirs.id, reason: 'nope' })).status, 400);
    assert.equal((await c.call('POST', '/api/reports', { messageId: theirs.id, reason: 'hateful', note: 'not ok' })).status, 200);
    const row = c.db.prepare('SELECT * FROM reports').get();
    assert.equal(row.reason, 'hateful');
    assert.equal(row.character_id, 'juno');
    assert.equal(row.text, theirs.text);
    await other.call('POST', '/api/onboarding', { name: 'Zed', interests: [] });
    assert.equal((await other.call('POST', '/api/reports', { messageId: theirs.id, reason: 'other' })).status, 404);
    // The admin sees it.
    const login = await fetch(`${c.base}/admin-api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'letmein' }) });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const list = await (await fetch(`${c.base}/admin-api/reports`, { headers: { cookie } })).json();
    assert.equal(list.reports[0].character_id, 'juno');
    assert.match(list.reports[0].character, /^Juno/);
    assert.equal((await fetch(`${c.base}/admin-api/reports`)).status, 401);
  } finally { c.close(); other.close(); }
});

test('with AI replies turned off, the model is never sent their messages', async () => {
  const seen = [];
  const ai = { reply: async (...a) => { seen.push(a); return { text: 'Model words.' }; }, transcribe: async () => 'hi' };
  const c = await appClient({ ai });
  try {
    const match = await startChat(c, { aiOk: false });
    assert.equal((await c.call('GET', '/api/me')).body.me.aiOk, false);
    await c.call('POST', `/api/chat/${match.id}/send`, { text: 'tell me about your day' });
    await settle();
    assert.equal(seen.length, 0);
    const voice = await c.call('POST', `/api/chat/${match.id}/send`, { voice: `data:audio/mp4;base64,${Buffer.from('x').toString('base64')}` });
    assert.equal(voice.status, 403);
    // Turned on in settings, the model writes the next reply.
    assert.equal((await c.call('POST', '/api/settings', { aiOk: true })).body.aiOk, true);
    await c.call('POST', `/api/chat/${match.id}/send`, { text: 'and now?' });
    await settle();
    assert.equal(seen.length, 1);
  } finally { c.close(); }
});

test('a new message goes to the phone only when the app is closed, and dead tokens are dropped', async () => {
  const sent = [];
  let gone = false;
  const push = { ios: { send: async (token, n) => { sent.push({ token, ...n }); return { ok: !gone, gone }; } } };
  const c = await appClient({ push });
  try {
    await c.call('POST', '/api/onboarding', { name: 'Kai', interests: [] });
    assert.equal((await c.call('POST', '/api/push', { token: 'short', platform: 'ios' })).status, 400);
    const reg = await c.call('POST', '/api/push', { token: 'a'.repeat(64), platform: 'ios' });
    assert.deepEqual(reg.body, { ok: true, enabled: true });
    const { body: { match } } = await c.call('POST', '/api/swipe', { characterId: 'juno', like: true });
    await settle();
    assert.equal(sent.length, 1, 'the opener arrives as a notification');
    assert.equal(sent[0].title, 'Juno');
    assert.equal(sent[0].data.matchId, match.id);
    assert.ok(sent[0].body.length > 0);

    // With the app open (a live event stream) nothing is pushed.
    const ctl = new AbortController();
    const stream = await fetch(`${c.base}/api/events`, { headers: { Authorization: `Bearer ${c.token()}` }, signal: ctl.signal });
    assert.equal(stream.status, 200);
    await c.call('POST', `/api/chat/${match.id}/send`, { text: 'hello there' });
    await settle();
    assert.equal(sent.length, 1);
    ctl.abort();
    await settle();

    // An uninstalled app's token is removed after its first failed push.
    gone = true;
    c.db.prepare('DELETE FROM messages').run();
    await c.call('POST', '/api/swipe', { characterId: 'soren', like: true });
    await settle();
    assert.equal(sent.length, 2);
    await settle();
    assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM push_tokens').get().n, 0);
  } finally { c.close(); }
});

test('a stale event connection no longer suppresses notification delivery', async (t) => {
  const sent = [];
  const c = await appClient({ push: { ios: { send: async (_, n) => { sent.push(n); return { ok: true }; } } } });
  const ctl = new AbortController();
  try {
    const m = await startChat(c);
    await c.call('POST', '/api/push', { token: 'b'.repeat(64), platform: 'ios' });
    const stream = await fetch(`${c.base}/api/events`, { headers: { Authorization: `Bearer ${c.token()}` }, signal: ctl.signal });
    assert.equal(stream.status, 200);
    const now = Date.now();
    t.mock.method(Date, 'now', () => now + 61000);
    await c.call('POST', '/api/chat/' + m.id + '/send', { text: 'hello there' });
    await settle();
    assert.equal(sent.length, 1);
  } finally { ctl.abort(); await settle(); c.close(); }
});

test('push sign-in tokens are valid JWTs', async () => {
  const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwt = signJwt({ alg: 'ES256', kid: 'K1' }, { iss: 'TEAM', iat: 1 }, ec.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const [h, p, s] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'K1' });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: ec.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));

  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('oauth2')) return { ok: true, json: async () => ({ access_token: 'AT', expires_in: 3600 }) };
    return { ok: false, status: 404, json: async () => ({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }) };
  };
  const fcm = fcmSender({ FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'p1', client_email: 'a@p1.iam', private_key: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }) }) }, fakeFetch);
  const r = await fcm.send('tok', { title: 'Juno', body: 'hi', data: { matchId: 3 } });
  assert.deepEqual([r.ok, r.gone], [false, true]);
  assert.equal(calls[1].url, 'https://fcm.googleapis.com/v1/projects/p1/messages:send');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer AT');
  assert.equal(JSON.parse(calls[1].init.body).message.data.matchId, '3');
  const assertion = new URLSearchParams(calls[0].init.body).get('assertion').split('.');
  assert.ok(crypto.verify('sha256', Buffer.from(`${assertion[0]}.${assertion[1]}`), rsa.publicKey, Buffer.from(assertion[2], 'base64url')));
});

test('default onboarding uses scripts and enabling AI never uploads earlier messages or pictures', async () => {
  const histories = [];
  const c = await appClient({ ai: { reply: async (id, history) => {
    histories.push(history);
    return { text: 'Fine.' };
  } } });
  try {
    const m = await startChat(c);
    const send = async (body) => {
      assert.equal((await c.call('POST', `/api/chat/${m.id}/send`, body)).status, 200);
      await settle();
    };
    assert.equal((await c.call('GET', '/api/me')).body.me.aiOk, false);
    await send({ text: 'private caption', image: 'data:image/png;base64,AQID' });
    assert.equal(histories.length, 0);
    await c.call('POST', '/api/settings', { aiOk: true });
    await send({ text: 'first public message' });
    assert.deepEqual(histories[0].map((h) => h.text), ['first public message']);
    await c.call('POST', '/api/settings', { aiOk: false });
    await send({ text: 'another private message' });
    await c.call('POST', '/api/onboarding', { name: 'Kai', aiOk: true });
    await send({ text: 'fresh start' });
    assert.equal(histories.length, 2);
    assert.deepEqual(histories[1].map((h) => h.text), ['fresh start']);
    assert.ok(histories.flat().every((h) => !h.image));
    assert.ok((await c.call('GET', `/api/chat/${m.id}/messages`)).body.messages.some((m) => m.text === 'private caption'));
  } finally { c.close(); }
});

test('revoking consent cancels follow-up speech and pictures, even after a quick re-enable', async () => {
  let release;
  const waiting = new Promise((r) => { release = r; });
  let media = 0;
  const c = await appClient({ ai: {
    transcribe: async () => 'send me a photo',
    reply: async () => { await waiting; return { text: 'Old reply', photo: 'a photo' }; },
    speak: async () => { media += 1; },
    picture: async () => { media += 1; },
  } });
  try {
    const m = await startChat(c, { aiOk: true });
    const r = await c.call('POST', `/api/chat/${m.id}/send`, { voice: 'data:audio/webm;base64,AQID' });
    assert.equal(r.status, 200);
    await c.call('POST', '/api/settings', { aiOk: false });
    await c.call('POST', '/api/settings', { aiOk: true });
    release();
    await settle();
    assert.equal(media, 0);
    assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM picture_log').get().n, 0);
    assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM pending_replies').get().n, 0);
  } finally { release(); c.close(); }
});

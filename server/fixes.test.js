import test from 'node:test';
import { playerClient } from './test-player.js';
import assert from 'node:assert/strict';
import { openDb } from './db.js';
import { createApp, RULES, ASKS_PICTURE } from './app.js';

async function client(ai = null) {
  const db = openDb(':memory:');
  const app = createApp(db, { pace: 0, ai, adminPassword: 'letmein' });
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  let cookie = '';
  const call = playerClient(async (method, url, body) => {
    const res = await fetch(base + url, {
      method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => ({})) };
  });
  return { call, db, close: () => { app.close(); server.close(); server.closeAllConnections(); } };
}
const settle = () => new Promise((r) => setTimeout(r, 80));

test('only whole words ask for a picture', () => {
  for (const yes of ['send me a pic', 'any pics?', 'got a selfie', 'show me your smile', 'can you send a picture', 'draw me a drawing', 'more photos please']) {
    assert.ok(ASKS_PICTURE.test(yes), yes);
  }
  for (const no of ['I picked up coffee', 'I dislike pickles', 'a picnic sounds nice', 'photography is my job', "I can't picture it", 'show me what you mean']) {
    assert.ok(!ASKS_PICTURE.test(no), no);
  }
});

test('speaking a voice reply takes its own slot from the AI budget, and falls back to text when none is left', async () => {
  const VOICE = `data:audio/webm;base64,${Buffer.from('recorded').toString('base64')}`;
  let spoken = 0;
  const ai = {
    reply: async () => ({ text: 'Here is my answer.', photo: null }),
    picture: async () => null,
    transcribe: async () => 'what are you up to?',
    speak: async () => { spoken += 1; return { mime: 'audio/mpeg', data: Buffer.from('0123') }; },
  };
  const { call, db, close } = await client(ai);
  const cap = RULES.aiPerUserPerDay;
  try {
    await call('POST', '/api/onboarding', { name: 'Ada', interests: [], aiOk: true });
    const { match } = (await call('POST', '/api/swipe', { characterId: 'juno', like: true })).body;
    await settle();
    const used = () => db.prepare('SELECT COUNT(*) AS n FROM ai_log').get().n;

    // With room in the budget: listening, writing and speaking each take a slot.
    const start = used();
    assert.equal((await call('POST', `/api/chat/${match.id}/send`, { voice: VOICE })).status, 200);
    await settle();
    assert.equal(spoken, 1);
    assert.equal(used() - start, 3);

    // Room for listening and writing only: the answer still comes, as text, and nothing goes over the cap.
    RULES.aiPerUserPerDay = used() + 2;
    assert.equal((await call('POST', `/api/chat/${match.id}/send`, { voice: VOICE })).status, 200);
    await settle();
    assert.equal(spoken, 1);
    assert.equal(used(), RULES.aiPerUserPerDay);
    const { messages } = (await call('GET', `/api/chat/${match.id}/messages`)).body;
    const answers = messages.filter((m) => m.sender === 'character' && m.text === 'Here is my answer.');
    assert.deepEqual(answers.map((m) => m.kind), ['voice', 'text']);
  } finally {
    RULES.aiPerUserPerDay = cap;
    close();
  }
});

test('an offer with a full pool of 5,000 codes can be saved, while other requests keep the small limit', async () => {
  const { call, db, close } = await client();
  try {
    await call('POST', '/admin-api/login', { password: 'letmein' });
    const codes = Array.from({ length: 5000 }, (_, i) => `WAVELENGTH-GIFT-CARD-${String(i).padStart(6, '0')}-ABCDEFGHIJ`).join('\n');
    assert.ok(JSON.stringify({ codes }).length > 200_000);
    const made = await call('POST', '/admin-api/offers', { kind: 'gift_card', title: 'Coffee on us', codes, trigger: 'ask' });
    assert.equal(made.status, 200);
    const id = made.body.offer.id;
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM offer_codes WHERE offer_id = ?').get(id).n, 5000);

    const more = Array.from({ length: 1000 }, (_, i) => `REFILL-${String(i).padStart(6, '0')}-ABCDEFGHIJKLMNOP`).join('\n');
    assert.equal((await call('PUT', `/admin-api/offers/${id}`, { kind: 'gift_card', title: 'Coffee on us', codes: more, trigger: 'ask' })).status, 200);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM offer_codes WHERE offer_id = ?').get(id).n, 6000);

    assert.equal((await call('PUT', '/admin-api/settings', { note: 'x'.repeat(30_000) })).status, 413);
  } finally { close(); }
});

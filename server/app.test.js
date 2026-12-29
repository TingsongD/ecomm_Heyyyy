import test from 'node:test';
import { playerClient } from './test-player.js';
import assert from 'node:assert/strict';
import { openDb } from './db.js';
import { createApp, RULES } from './app.js';
import { planReply, detectIntent } from './engine.js';
import { CHARACTERS, levelFor } from './characters.js';

async function client(pace = 0, ai = null) {
  const db = openDb(':memory:');
  const app = createApp(db, { pace, ai, adminPassword: 'letmein' });
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  let cookie = '';
  const call = playerClient(async (method, url, body) => {
    const res = await fetch(base + url, {
      method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  });
  return { call, db, base, cookie: () => cookie, close: () => { app.close(); server.close(); server.closeAllConnections(); } };
}
const settle = () => new Promise((r) => setTimeout(r, 60));

test('levels follow the score', () => {
  assert.equal(levelFor(0).name, 'Strangers');
  assert.equal(levelFor(35).level, 2);
  assert.equal(levelFor(100).next, null);
});

test('every character has complete content', () => {
  for (const c of CHARACTERS) {
    assert.ok(c.opener && c.defaults.length >= 3 && c.prompts.length >= 2 && c.date.scenes.length >= 3, c.id);
  }
});

test('intent detection and scripted replies', () => {
  assert.equal(detectIntent('hey there'), 'greeting');
  assert.equal(detectIntent('you are so funny'), 'compliment');
  const state = {};
  assert.equal(planReply('juno', state, { text: 'shut up' }).delta, -4);
  assert.equal(planReply('juno', state, { text: 'I love that album' }).delta, 3);
  const third = planReply('juno', state, { text: 'tell me something else about tonight' });
  assert.ok(third.messages.at(-1).meta.choices, 'third message brings a choice prompt');
  assert.equal(planReply('juno', state, { text: '', choiceId: 0 }).delta, 4);
});

test('swipe, chat, energy, unlock and date flow', async () => {
  const { call, close } = await client();
  try {
    await call('GET', '/api/me');
    assert.equal((await call('POST', '/api/onboarding', { name: 'Sam', interests: ['sea', 'books'] })).body.me.name, 'Sam');
    const deck = (await call('GET', '/api/deck')).body.deck;
    assert.equal(deck.length, CHARACTERS.length);
    assert.equal(deck[0].id, 'soren', 'most shared interests first');
    await call('POST', '/api/swipe', { characterId: deck[1].id, like: false });
    const match = (await call('POST', '/api/swipe', { characterId: 'soren', like: true })).body.match;
    assert.equal((await call('GET', '/api/deck')).body.deck.length, CHARACTERS.length - 2);
    await settle();
    let chat = (await call('GET', `/api/chat/${match.id}/messages`)).body;
    assert.equal(chat.messages.length, 1);
    assert.equal(chat.messages[0].sender, 'character');

    const lines = ['I love the sea', 'my dog is called Biscuit', 'I read a novel a week', 'coffee keeps me going'];
    for (const text of lines) {
      const sent = await call('POST', `/api/chat/${match.id}/send`, { text });
      assert.equal(sent.status, 200);
      await settle();
      if (text === lines[2]) {
        const mid = (await call('GET', `/api/chat/${match.id}/messages`)).body;
        assert.ok(mid.messages.at(-1).meta.choices, 'a choice prompt was asked');
      }
    }
    chat = (await call('GET', `/api/chat/${match.id}/messages`)).body;
    assert.equal((await call('GET', '/api/me')).body.me.wallet.energy, RULES.maxEnergy - 4);
    assert.ok(chat.match.score > 10);
    assert.ok(!chat.messages.some((m) => m.meta.choices), 'answering in free text retires the choices');
    const card = chat.messages.find((m) => m.kind === 'postcard');
    assert.equal(card.text, '', 'locked postcards hide their caption');
    const unlocked = await call('POST', `/api/messages/${card.id}/unlock`, { cost: card.meta.cost });
    assert.equal(unlocked.body.wallet.gems, RULES.startGems - RULES.unlockCost + RULES.levelUpGems * chat.match.level.level);
    assert.ok(unlocked.body.message.text.length > 0);

    assert.equal((await call('POST', `/api/date/${match.id}/start`, { completed: 0, energy: RULES.dateEnergy, cost: 0 })).status, chat.match.level.level >= 2 ? 200 : 403);
    assert.equal((await call('POST', '/api/gems/claim')).status, 200);
    assert.equal((await call('POST', '/api/gems/claim')).status, 409);
    assert.equal((await call('POST', '/api/energy/refill', { cost: RULES.refillCost })).body.wallet.energy, RULES.maxEnergy);
  } finally { close(); }
});

test('rudeness ends a chat and gems rekindle it', async () => {
  const { call, close } = await client();
  try {
    await call('POST', '/api/onboarding', { name: 'Sam' });
    const match = (await call('POST', '/api/swipe', { characterId: 'dax', like: true })).body.match;
    await settle();
    for (let i = 0; i < 3; i++) { await call('POST', `/api/chat/${match.id}/send`, { text: 'you are boring' }); await settle(); }
    assert.equal((await call('GET', '/api/matches')).body.matches[0].ended, true);
    assert.equal((await call('POST', `/api/chat/${match.id}/send`, { text: 'hi' })).status, 409);
    assert.equal((await call('POST', `/api/chat/${match.id}/rekindle`, { cost: RULES.rekindleCost })).body.match.ended, false);
  } finally { close(); }
});

test('starting over while a reply is pending does not crash, and "boring day" is not rude', async () => {
  assert.notEqual(detectIntent('I had a boring day'), 'rude');
  assert.equal(detectIntent('you are boring'), 'rude');
  assert.equal(detectIntent('you’re boring'), 'rude');
  assert.equal(detectIntent('you are really boring'), 'rude');
  // Paced, so the first reply is still pending when the second send arrives.
  const t = await client(0.2);
  try {
    await t.call('POST', '/api/onboarding', { name: 'Sam', interests: [] });
    const deck = (await t.call('GET', '/api/deck')).body.deck;
    const match = (await t.call('POST', '/api/swipe', { characterId: deck[0].id, like: true })).body.match;
    while ((await t.call('GET', '/api/matches')).body.matches[0].replying) await settle();
    assert.equal((await t.call('POST', `/api/chat/${match.id}/send`, { text: 'hello there' })).status, 200);
    assert.equal((await t.call('POST', `/api/chat/${match.id}/send`, { text: 'again' })).status, 409);
    assert.equal((await t.call('POST', '/api/reset')).status, 200);
    await settle();
    assert.equal((await t.call('GET', '/api/me')).body.me.onboarded, true);
    assert.equal((await t.call('GET', '/api/matches')).body.matches.length, 0);
    const again = (await t.call('GET', '/api/deck')).body;
    assert.equal(again.deck.length, CHARACTERS.length);
    await t.call('POST', '/api/swipe', { characterId: again.deck[0].id, like: false });
    assert.equal((await t.call('GET', '/api/deck')).body.passed, 1);
    assert.equal((await t.call('POST', '/api/swipe/undo', { characterId: again.deck[0].id })).status, 200);
    assert.equal((await t.call('GET', '/api/deck')).body.deck.length, CHARACTERS.length);
  } finally { t.close(); }
});

test('replies answer the question, match whole words and do not repeat', () => {
  for (const t of ['my job is boring lately', 'the weather here is ugly today', 'sorry, this dumb phone keeps autocorrecting me', 'ugh, stupid autocorrect, sorry']) {
    assert.notEqual(detectIntent(t), 'rude', t);
  }
  assert.equal(detectIntent('you’re so dumb'), 'rude');
  assert.notEqual(detectIntent('do you ever get lonely in the studio?'), 'sad');
  assert.notEqual(detectIntent('see you around the bog then'), 'bye');
  assert.equal(detectIntent('😂'), 'laugh');
  const say = (id, text, state = {}) => planReply(id, state, { text, name: 'Sam' }).messages[0].text;
  assert.match(say('juno', 'what’s my name?'), /Sam/);
  assert.doesNotMatch(say('juno', 'my team lost the football match today'), /cup three/);
  assert.doesNotMatch(say('wren', 'I already told you about the fox'), /book/i);
  const state = {};
  const seen = [];
  for (let i = 0; i < 18; i++) seen.push(say('dax', `I went for a walk and thought about thing number ${i}`, state));
  assert.equal(new Set(seen).size, seen.length);
  // Higher levels open more lines, and a line never comes back to back once they run out.
  for (let i = 0; i < 60; i++) seen.push(planReply('dax', state, { text: `still walking ${i}`, level: 4 }).messages[0].text);
  assert.ok(new Set(seen).size >= 34);
  seen.forEach((l, i) => assert.notEqual(l, seen[i - 1]));
});

test('the second date costs gems once, resuming is free, and a keepsake photo arrives at the top level', async () => {
  const t = await client();
  try {
    await t.call('POST', '/api/onboarding', { name: 'Sam', interests: [] });
    const deck = (await t.call('GET', '/api/deck')).body.deck;
    const match = (await t.call('POST', '/api/swipe', { characterId: deck[0].id, like: true })).body.match;
    await settle();
    assert.equal((await t.call('POST', `/api/date/${match.id}/start`, { idx: 1 })).status, 403);
    assert.equal((await t.call('POST', `/api/date/${match.id}/start`, { resume: true })).status, 409);
    t.db.prepare('UPDATE matches SET score = 60 WHERE id = ?').run(match.id);
    const started = await t.call('POST', `/api/date/${match.id}/start`, { idx: 1, completed: 0, energy: RULES.dateEnergy, cost: RULES.secondDateGems });
    assert.equal(started.status, 200);
    assert.equal(started.body.wallet.gems, RULES.startGems - RULES.secondDateGems);
    assert.equal(started.body.wallet.energy, RULES.maxEnergy - RULES.dateEnergy);
    // Resuming a paused date charges nothing.
    const resumed = await t.call('POST', `/api/date/${match.id}/start`, { resume: true });
    assert.deepEqual([resumed.body.date.idx, resumed.body.wallet.gems, resumed.body.wallet.energy],
      [1, started.body.wallet.gems, started.body.wallet.energy]);
    let d = resumed.body;
    while (!d.date.finished) d = (await t.call('POST', `/api/date/${match.id}/choose`, { choiceId: d.date.scene.choices[0].id })).body;
    assert.ok(d.date.gained > RULES.dateBonus);
    assert.equal(d.match.dates[1].completed, 1);
    await settle();
    const after = (await t.call('GET', `/api/chat/${match.id}/messages`)).body.messages;
    assert.ok(after.some((m) => m.sender === 'character' && m.id > d.messages[0].id), 'the character mentions the date');
    // A replay costs energy but no gems and adds no points.
    const gems = (await t.call('GET', '/api/me')).body.me.wallet.gems;
    const replay = await t.call('POST', `/api/date/${match.id}/start`, { idx: 1, completed: 1, energy: RULES.dateEnergy, cost: 0 });
    assert.equal(replay.body.wallet.gems, gems);
    d = replay.body;
    while (!d.date.finished) d = (await t.call('POST', `/api/date/${match.id}/choose`, { choiceId: d.date.scene.choices[0].id })).body;
    assert.equal(d.date.gained, 0);

    t.db.prepare('UPDATE matches SET score = 90 WHERE id = ?').run(match.id);
    await t.call('POST', `/api/chat/${match.id}/send`, { text: 'tell me something new today' });
    await settle();
    const keepsake = (await t.call('GET', `/api/chat/${match.id}/messages`)).body.messages.filter((m) => m.kind === 'postcard').pop();
    assert.equal(keepsake.meta.cost, RULES.keepsakeCost);
    const before = (await t.call('GET', '/api/me')).body.me.wallet.gems;
    const opened = await t.call('POST', `/api/messages/${keepsake.id}/unlock`, { cost: keepsake.meta.cost });
    assert.equal(opened.body.wallet.gems, before - RULES.keepsakeCost);
    assert.ok(opened.body.message.text.length > 10);

    // A configured zero must not fall back to the default price.
    const free = t.db.prepare("INSERT INTO messages (match_id, sender, kind, text, meta, created_at) VALUES (?, 'character', 'postcard', 'free', ?, 0)")
      .run(match.id, JSON.stringify({ locked: true, cost: 0 }));
    const freeUnlock = await t.call('POST', `/api/messages/${free.lastInsertRowid}/unlock`, { cost: 0 });
    assert.equal(freeUnlock.body.wallet.gems, opened.body.wallet.gems);
  } finally { t.close(); }
});

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('a picture can be sent without a model and is only served to its owner', async () => {
  const c = await client();
  await c.call('POST', '/api/onboarding', { name: 'Ada', interests: [], aiOk: true });
  const { body: { match } } = await c.call('POST', '/api/swipe', { characterId: 'juno', like: true });
  await settle();
  assert.equal((await c.call('POST', `/api/chat/${match.id}/send`, { image: 'data:text/html;base64,PGI+' })).status, 400);
  const sent = await c.call('POST', `/api/chat/${match.id}/send`, { image: PIXEL });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.message.kind, 'image');
  await settle();
  const { body: { messages } } = await c.call('GET', `/api/chat/${match.id}/messages`);
  assert.match(messages.at(-1).text, /picture/);
  const url = `/api/media/${sent.body.message.meta.media}`;
  const own = await fetch(c.base + url, { headers: { cookie: c.cookie() } });
  assert.equal(own.status, 200);
  assert.equal(own.headers.get('content-type'), 'image/png');
  // A different browser has no such picture.
  assert.equal((await fetch(c.base + url)).status, 401);
  c.close();
});

test('with a model the reply is written from the picture and can carry a generated one', async () => {
  const seen = [];
  const ai = {
    reply: async (id, history, opts) => { seen.push({ history, opts }); return { text: 'That is a very small dog.', photo: opts.mayPhoto ? 'the booth at night' : null }; },
    picture: async () => ({ mime: 'image/png', data: Buffer.from('fake') }),
  };
  const c = await client(0, ai);
  await c.call('POST', '/api/onboarding', { name: 'Ada', interests: [], aiOk: true });
  const { body: { match } } = await c.call('POST', '/api/swipe', { characterId: 'juno', like: true });
  await settle();
  await c.call('POST', `/api/chat/${match.id}/send`, { text: 'my dog, send me a photo back', image: PIXEL });
  await settle();
  assert.equal(seen[0].history.at(-1).image, PIXEL);
  assert.equal(seen[0].opts.mayPhoto, true);
  const { body: { messages } } = await c.call('GET', `/api/chat/${match.id}/messages`);
  const mine = messages.filter((x) => x.sender === 'character');
  assert.ok(mine.some((x) => x.text === 'That is a very small dog.'));
  const pic = mine.find((x) => x.kind === 'image');
  assert.ok(pic?.meta.media);
  // Right after a picture, another is not offered unless asked for.
  await c.call('POST', `/api/chat/${match.id}/send`, { text: 'nice' });
  await settle();
  assert.equal(seen[1].opts.mayPhoto, false);
  assert.equal(seen[1].history.at(-1).image, null);
  // The picture sent earlier is still shown, so a follow-up about it can be answered.
  assert.equal(seen[1].history.find((h) => h.sender === 'user' && h.image)?.image, PIXEL);
  // Asking skips the gap, but not the daily cap.
  for (let i = 0; i < RULES.userPicturesPerDay + 1; i += 1) {
    c.db.prepare('UPDATE users SET energy = 20').run();
    await c.call('POST', `/api/chat/${match.id}/send`, { text: 'send a photo' });
    await settle();
  }
  assert.equal(seen.filter((s) => s.opts.mayPhoto).length, RULES.userPicturesPerDay);
  assert.equal(seen.at(-1).opts.mayPhoto, false);
  c.close();
});

test('a voice message is transcribed, answered out loud, and playable in byte ranges', async () => {
  const VOICE = `data:audio/webm;codecs=opus;base64,${Buffer.from('recorded').toString('base64')}`;
  const plain = await client(0);
  await plain.call('POST', '/api/onboarding', { name: 'Ada', interests: [], aiOk: true });
  const scripted = (await plain.call('POST', '/api/swipe', { characterId: 'juno', like: true })).body.match;
  await settle();
  assert.equal((await plain.call('POST', `/api/chat/${scripted.id}/send`, { voice: VOICE })).status, 503);
  plain.close();

  let heard = 'what are you listening to?';
  let spoken = { mime: 'audio/mpeg', data: Buffer.from('0123456789') };
  const ai = {
    reply: async () => ({ text: 'A record I found yesterday.', photo: null }),
    picture: async () => null,
    transcribe: async () => heard,
    speak: async () => spoken,
  };
  const c = await client(0, ai);
  await c.call('POST', '/api/onboarding', { name: 'Ada', interests: [], aiOk: true });
  const { body: { match } } = await c.call('POST', '/api/swipe', { characterId: 'juno', like: true });
  await settle();
  assert.equal((await c.call('POST', `/api/chat/${match.id}/send`, { voice: 'data:text/html;base64,PGI+' })).status, 400);
  const sent = await c.call('POST', `/api/chat/${match.id}/send`, { voice: VOICE });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.message.kind, 'voice');
  assert.equal(sent.body.message.text, heard);
  await settle();
  let { body: { messages } } = await c.call('GET', `/api/chat/${match.id}/messages`);
  const answer = messages.find((x) => x.sender === 'character' && x.kind === 'voice');
  assert.equal(answer.text, 'A record I found yesterday.');
  const part = await fetch(`${c.base}/api/media/${answer.meta.media}`, { headers: { cookie: c.cookie(), range: 'bytes=2-5' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await part.text(), '2345');

  // If it cannot be spoken, the reply still arrives, as text.
  spoken = null;
  await c.call('POST', `/api/chat/${match.id}/send`, { voice: VOICE });
  await settle();
  ({ body: { messages } } = await c.call('GET', `/api/chat/${match.id}/messages`));
  assert.equal(messages.filter((x) => x.kind === 'voice' && x.sender === 'character').length, 1);
  assert.ok(messages.some((x) => x.kind === 'text' && x.text === 'A record I found yesterday.'));

  // A recording with no words in it does not block the chat; it costs energy, a failed listen does not.
  const energy = () => c.db.prepare('SELECT energy FROM users').get().energy;
  const before = energy();
  heard = null;
  assert.equal((await c.call('POST', `/api/chat/${match.id}/send`, { voice: VOICE })).status, 502);
  assert.equal(energy(), before);
  heard = ' ';
  assert.equal((await c.call('POST', `/api/chat/${match.id}/send`, { voice: VOICE })).status, 422);
  assert.equal(energy(), before - 1);
  // A long recording keeps all its words.
  heard = 'word '.repeat(200);
  assert.equal((await c.call('POST', `/api/chat/${match.id}/send`, { voice: VOICE })).body.message.text.length, 999);
  await settle();
  assert.equal((await c.call('POST', `/api/chat/${match.id}/send`, { text: 'hello' })).status, 200);
  c.close();
});

test('admin dashboard needs the password and manages offers and settings', async () => {
  const { call, close } = await client();
  try {
    assert.equal((await call('GET', '/admin-api/offers')).status, 401);
    assert.equal((await call('POST', '/admin-api/login', { password: 'nope' })).status, 401);
    const login = await call('POST', '/admin-api/login', { password: 'letmein' });
    assert.equal(login.status, 200);
  } finally { close(); }
});

test('a character sends an offer once when asked, and only while it lasts', async () => {
  const { call, close, base, db } = await client();
  const admin = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie: admin.cookie || '' }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) admin.cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  try {
    await admin('POST', '/admin-api/login', { password: 'letmein' });
    assert.equal((await admin('POST', '/admin-api/offers', { title: 'No code' })).status, 400);
    const offer = (await admin('POST', '/admin-api/offers', { kind: 'gift_card', title: 'Coffee on us', codes: 'WAVE-10', value: '$10', trigger: 'ask', maxGrants: 1 })).body.offer;
    assert.equal(offer.granted, 0);

    await call('GET', '/api/me');
    await call('POST', '/api/onboarding', { name: 'Sam', interests: ['sea'] });
    const match = (await call('POST', '/api/swipe', { characterId: 'soren', like: true })).body.match;
    await settle();
    db.exec('UPDATE users SET created_at = created_at - 86400001');
    // Below Close, characters do not send gifts.
    await call('POST', `/api/chat/${match.id}/send`, { text: 'do you have a coupon for me?' });
    await settle();
    assert.equal((await call('GET', `/api/chat/${match.id}/messages`)).body.messages.filter((m) => m.kind === 'offer').length, 0);
    db.prepare('UPDATE matches SET score = 70').run();
    db.prepare('UPDATE users SET energy = 20').run();
    await call('POST', `/api/chat/${match.id}/send`, { text: 'any coupons today?' });
    await settle();
    let offers = (await call('GET', `/api/chat/${match.id}/messages`)).body.messages.filter((m) => m.kind === 'offer');
    assert.equal(offers.length, 1);
    assert.equal(offers[0].meta.code, 'WAVE-10');
    // Asking again does not send the same offer twice.
    await call('POST', `/api/chat/${match.id}/send`, { text: 'another gift card please' });
    await settle();
    offers = (await call('GET', `/api/chat/${match.id}/messages`)).body.messages.filter((m) => m.kind === 'offer');
    assert.equal(offers.length, 1);
    assert.equal((await admin('GET', '/admin-api/offers')).body.offers[0].granted, 1);
    assert.equal((await admin('GET', `/admin-api/offers/${offer.id}/grants`)).body.grants[0].name, 'Sam');
    assert.equal((await admin('GET', '/admin-api/overview')).body.offersSent, 1);

    // One gift a month from a character: a second offer waits, until the limit is raised.
    await admin('POST', '/admin-api/offers', { kind: 'coupon', title: 'Tea too', code: 'TEA-5', trigger: 'ask' });
    await call('POST', `/api/chat/${match.id}/send`, { text: 'any other voucher?' });
    await settle();
    assert.equal((await call('GET', `/api/chat/${match.id}/messages`)).body.messages.filter((m) => m.kind === 'offer').length, 1);
    assert.equal(RULES.giftsPerMonth, 1);
    await admin('PUT', '/admin-api/settings', { rules: { giftsPerMonth: 2 } });
    await call('POST', `/api/chat/${match.id}/send`, { text: 'I would love another voucher' });
    await settle();
    assert.equal((await call('GET', `/api/chat/${match.id}/messages`)).body.messages.filter((m) => m.kind === 'offer').length, 2);
    // Raising the lowest gift level while a gift is on its way holds that gift back.
    await admin('POST', '/admin-api/offers', { kind: 'coupon', title: 'Cake', code: 'CAKE-5', trigger: 'ask' });
    await admin('PUT', '/admin-api/settings', { rules: { giftsPerMonth: 3 } });
    db.prepare('UPDATE users SET energy = 20').run();
    await call('POST', `/api/chat/${match.id}/send`, { text: 'any deals for cake?' });
    await admin('PUT', '/admin-api/settings', { rules: { giftMinLevel: 4 } });
    await settle();
    assert.equal((await call('GET', `/api/chat/${match.id}/messages`)).body.messages.filter((m) => m.kind === 'offer').length, 2);
    await admin('PUT', '/admin-api/settings', { rules: { giftsPerMonth: 1, giftMinLevel: 3 } });

    const before = RULES.dailyGems;
    assert.equal((await admin('PUT', '/admin-api/settings', { rules: { dailyGems: 40 } })).body.rules.dailyGems, 40);
    assert.equal((await call('GET', '/api/me')).body.rules.dailyGems, 40);
    assert.equal((await admin('PUT', '/admin-api/settings', { rules: { maxEnergy: 0 } })).status, 400);
    await admin('PUT', '/admin-api/settings', { rules: { dailyGems: before } });

    await admin('PUT', '/admin-api/characters/juno', { role: 'Morning radio host', hidden: true });
    const deck = (await call('GET', '/api/deck')).body.deck;
    assert.ok(!deck.some((c) => c.id === 'juno'));
    await admin('PUT', '/admin-api/characters/juno', {});
    assert.ok((await call('GET', '/api/deck')).body.deck.some((c) => c.id === 'juno' && c.role === 'Late-night radio host'));
  } finally { close(); }
});

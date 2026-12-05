import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.js';
import { createApp, RULES } from './app.js';
import { planReply, detectIntent } from './engine.js';
import { CHARACTERS, levelFor } from './characters.js';

async function client() {
  const app = createApp(openDb(':memory:'), { pace: 0 });
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, {
      method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  return { call, close: () => { app.close(); server.close(); server.closeAllConnections(); } };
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
  assert.equal(planReply('juno', state, { text: 'shut up' }).delta, -5);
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
    const unlocked = await call('POST', `/api/messages/${card.id}/unlock`);
    assert.equal(unlocked.body.wallet.gems, RULES.startGems - RULES.unlockCost + RULES.levelUpGems * chat.match.level.level);
    assert.ok(unlocked.body.message.text.length > 0);

    assert.equal((await call('POST', `/api/date/${match.id}/start`)).status, chat.match.level.level >= 2 ? 200 : 403);
    assert.equal((await call('POST', '/api/gems/claim')).status, 200);
    assert.equal((await call('POST', '/api/gems/claim')).status, 409);
    assert.equal((await call('POST', '/api/energy/refill')).body.wallet.energy, RULES.maxEnergy);
  } finally { close(); }
});

test('rudeness ends a chat and gems rekindle it', async () => {
  const { call, close } = await client();
  try {
    await call('GET', '/api/me');
    const match = (await call('POST', '/api/swipe', { characterId: 'dax', like: true })).body.match;
    await settle();
    for (let i = 0; i < 2; i++) { await call('POST', `/api/chat/${match.id}/send`, { text: 'you are boring' }); await settle(); }
    assert.equal((await call('GET', '/api/matches')).body.matches[0].ended, true);
    assert.equal((await call('POST', `/api/chat/${match.id}/send`, { text: 'hi' })).status, 409);
    assert.equal((await call('POST', `/api/chat/${match.id}/rekindle`)).body.match.ended, false);
  } finally { close(); }
});

test('starting over while a reply is pending does not crash, and "boring day" is not rude', async () => {
  assert.notEqual(detectIntent('I had a boring day'), 'rude');
  assert.equal(detectIntent('you are boring'), 'rude');
  assert.equal(detectIntent('you’re boring'), 'rude');
  assert.equal(detectIntent('you are really boring'), 'rude');
  const t = await client();
  try {
    await t.call('POST', '/api/onboarding', { name: 'Sam', interests: [] });
    const deck = (await t.call('GET', '/api/deck')).body.deck;
    const match = (await t.call('POST', '/api/swipe', { characterId: deck[0].id, like: true })).body.match;
    await settle();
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

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMessages, callName, closeTopLayer, localWallet, parseEvent, typingOf, unansweredChoices, walletAt, walletChangesAt, withLatest, withMatch, withMatches,
} from './state.js';

test('typing follows the refreshed list, so a reply that landed while away clears it', () => {
  assert.deepEqual(typingOf([{ id: 1, replying: true }, { id: 2, replying: false }]), { 1: true });
  assert.deepEqual(typingOf([{ id: 1, replying: false }]), {});
});

test("Android's Back closes the picture viewer first, then a dialog, then the menu", () => {
  globalThis.KeyboardEvent ??= class extends Event { constructor(type, init) { super(type, init); this.key = init?.key; } };
  const done = [];
  const fake = (els) => ({ querySelector: (sel) => els[sel] || null });
  const close = { click: () => done.push('viewer') };
  const dialog = { dispatchEvent: (e) => done.push(`dialog:${e.key}`) };
  const menu = { click: () => done.push('menu') };
  const open = '.more-toggle[aria-expanded="true"]';

  assert.equal(closeTopLayer(fake({ '.viewer-close': close, '.overlay': dialog, [open]: menu })), true);
  assert.deepEqual(done, ['viewer']);
  assert.equal(closeTopLayer(fake({ '.overlay': dialog, [open]: menu })), true);
  assert.deepEqual(done, ['viewer', 'dialog:Escape']);
  assert.equal(closeTopLayer(fake({ [open]: menu })), true);
  assert.deepEqual(done, ['viewer', 'dialog:Escape', 'menu']);
  assert.equal(closeTopLayer(fake({})), false);
});

test('a character goes by the name people use for them', () => {
  assert.equal(callName({ name: 'Lady Catherine de Bourgh', callName: 'Lady Catherine' }), 'Lady Catherine');
  assert.equal(callName({ name: 'Juno Vale' }), 'Juno');
});

const REGEN = 180000;
test('energy comes back on the phone without asking the server', () => {
  const w = { energy: 5, maxEnergy: 20, nextEnergyAt: 1000, gems: 3 };
  assert.equal(walletAt(w, REGEN, 999), w, 'nothing changed, so nothing is redrawn');
  assert.deepEqual(walletAt(w, REGEN, 1000), { ...w, energy: 6, nextEnergyAt: 1000 + REGEN });
  // The phone slept for an hour: everything it missed is added at once.
  assert.deepEqual(walletAt(w, REGEN, 1000 + 3600000), { ...w, energy: 20, nextEnergyAt: null });
  assert.equal(walletAt(w, REGEN, 1000 + REGEN * 2 + 1).energy, 8);
});
test('daily gems open at the turn of the day', () => {
  const w = { energy: 20, maxEnergy: 20, nextEnergyAt: null, canClaim: false, nextClaimAt: 5000 };
  assert.equal(walletAt(w, REGEN, 4999).canClaim, false);
  assert.deepEqual(walletAt(w, REGEN, 5000), { ...w, canClaim: true, nextClaimAt: 5000 + 86400000 });
  assert.equal(walletChangesAt(w), 5000);
  assert.equal(walletChangesAt({ nextEnergyAt: null }), Infinity);
});
test('a phone whose clock is wrong still counts down correctly', () => {
  const w = localWallet({ energy: 1, nextEnergyAt: 10000 + 60000, nextClaimAt: null, now: 10000 }, 500000);
  assert.equal(w.nextEnergyAt - 500000, 60000);
  assert.equal(w.nextClaimAt, null);
});

test('only an unanswered prompt survives a gift or date follow-up', () => {
  const choices = [{ id: 'prompt.0' }];
  const chat = [{ sender: 'character', meta: { choices } }, { sender: 'system' },
    { sender: 'character', kind: 'offer' }, { sender: 'character', kind: 'text' }];
  assert.equal(unansweredChoices(chat), choices);
  assert.equal(unansweredChoices([...chat, { sender: 'user' }]), null);
});

test('a short list from the server keeps the detail the app already had', () => {
  const full = { id: 1, unread: 2, last: { at: 1 }, dates: ['a date'], character: { id: 'juno', name: 'Juno', bio: 'Radio host.' } };
  const [m, n] = withMatches([full], [{ id: 1, unread: 0, last: { at: 5 }, character: { id: 'juno', name: 'Juno' } }, { id: 2, character: { id: 'dax' } }]);
  assert.deepEqual([m.unread, m.dates, m.character.bio], [0, ['a date'], 'Radio host.']);
  assert.equal(n.id, 2);
  // A new message moves its chat to the top.
  assert.deepEqual(withMatch([{ id: 3, last: { at: 9 }, character: {} }, full], { id: 1, last: { at: 10 }, character: {} }).map((x) => x.id), [1, 3]);
});

const ids = (list) => list.map((m) => m.id);
const page = (...list) => list.map((id) => ({ id }));
test('messages are never shown twice', () => {
  assert.deepEqual(ids(addMessages(page(1, 2), page(2, 3))), [1, 2, 3]);
  assert.deepEqual(ids(addMessages(page(1, 3), page(2))), [1, 2, 3]);
  const same = page(1);
  assert.equal(addMessages(same, []), same);
});
test('catching up after a dropped connection keeps older messages, and leaves no hole', () => {
  // 1 to 4 on screen, and 5 arrived meanwhile.
  let r = withLatest(page(1, 2, 3, 4), { messages: page(3, 4, 5), more: true }, false);
  assert.deepEqual([ids(r.messages), r.more], [[1, 2, 3, 4, 5], false]);
  // So much arrived that the two do not meet: start from the newest page and offer the rest.
  r = withLatest(page(1, 2), { messages: page(8, 9), more: true }, false);
  assert.deepEqual([ids(r.messages), r.more], [[8, 9], true]);
  r = withLatest(page(1, 2, 3, 6), { messages: page(3, 4, 5), more: true }, false);
  assert.deepEqual([ids(r.messages), r.more], [[1, 2, 3, 4, 5, 6], false]);
  assert.deepEqual(ids(withLatest(page(6), { messages: page(4, 5), more: true }, false).messages), [4, 5, 6]);
  assert.deepEqual(ids(withLatest(page(6), { messages: [] }, false).messages), [6]);
  r = withLatest([], { messages: [], more: false }, true);
  assert.deepEqual([r.messages, r.more], [[], false]);
});

test('live events are read from the raw stream', () => {
  assert.deepEqual(parseEvent('event: typing\ndata: {"matchId":1}'), { type: 'typing', data: '{"matchId":1}' });
  assert.deepEqual(parseEvent('data: a\ndata: b'), { type: 'message', data: 'a\nb' });
  assert.equal(parseEvent('retry: 2000'), null);
  assert.equal(parseEvent(': keep-alive'), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { isCrisis, planCrisis, planReply } from './engine.js';

test('someone talking about ending their life is recognised, and everyday talk is not', () => {
  for (const t of ['I want to kill myself', 'i don’t want to live anymore', "I don't want to be alive", 'thinking about suicide', 'I want to end my life', 'I want to die']) {
    assert.ok(isCrisis(t), t);
  }
  for (const t of ['this homework is killing me', 'I died laughing', 'I could kill for a coffee', 'dying to see you', 'my phone died', 'the plant died', 'you slay', 'live a little']) {
    assert.ok(!isCrisis(t), t);
  }
});

test('the answer steps out of the story, gives a number to call, and stays gentle for a few messages', () => {
  const state = {};
  const first = planCrisis(state);
  assert.match(first.messages.map((m) => m.text).join(' '), /988/);
  assert.ok(first.delta >= 0);
  assert.ok(!first.messages.some((m) => m.kind !== 'text' || m.meta?.choices));
  const next = [1, 2, 3].map(() => planReply('dax', state, { text: 'I do not know' }));
  for (const plan of next) {
    assert.ok(plan.delta >= 0);
    assert.ok(!plan.messages.some((m) => m.kind === 'postcard' || m.meta?.choices), 'no games and nothing to buy');
  }
  assert.equal(new Set(next.map((p) => p.messages[0].text)).size, 3);
});

test('repeating free text cannot earn points through a different reply branch', () => {
  const state = {};
  const score = (text) => planReply('juno', state, { text }).delta;
  assert.equal(score('You are so funny!'), 2);
  assert.ok(score('what is your favourite song?') > 0);
  assert.equal(score('YOU are  so funny...'), 0);
  assert.equal(score('what is your favourite song'), 0);
  for (let i = 0; i < 25; i++) assert.equal(score('You are so funny!'), 0);
  assert.equal(score('shut up'), -4);
  assert.equal(score('shut up'), -4);
});

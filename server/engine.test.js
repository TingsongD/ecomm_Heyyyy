import test from 'node:test';
import { declaresMinor } from './support.js';
import { CLASSICS } from './classics/index.js';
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

test('support recognizes distress without treating devices or film titles as a crisis', () => {
  for (const text of ['I wish I was dead', 'I wish I were dead', 'there is no reason to live',
    'there’s nothing left to live for', 'I want to take my own life', 'I hope I never wake up',
    'I don’t want to wake up', 'Everyone would be better off without me', 'no point in living',
    'I wish I had never been born', 'I just want to die', 'I am going to hurt myself',
    'I might end it tonight', 'I want to disappear forever', "I'm too tired to go on", 'I feel like a burden to everyone',
    'I can’t go on', 'I watched Suicide Squad and I want to die', 'my phone is going to die but I feel suicidal']) {
    assert.ok(isCrisis(text), text);
  }
  for (const text of ['my phone is going to die', 'battery is about to die', 'I just watched Suicide Squad',
    'I could die laughing', 'I want to end it with my boyfriend', 'I’m going to die of laughter', 'my laptop is going to die', "I can't go on a date", "I don't want to wake up early", 'take my life savings']) assert.ok(!isCrisis(text), text);
});

test('age holds target present disclosures', () => {
  for (const line of ["I'm 17", 'I am 15 years old', 'im only 14!', 'I’m under 18', 'I am a minor', 'I’m sixteen.']) assert.ok(declaresMinor(line), line);
  for (const line of ['I was 15', 'she is 16', 'I’m 15 minutes late', "I'm 18", 'I am 17 miles away', 'I am 150']) assert.ok(!declaresMinor(line), line);
});

test('both dates for each classic receive a supported illustration', () => {
  const art = CLASSICS.CHARACTERS.flatMap((c) => [c.date.art, CLASSICS.MORE[c.id].date.art]);
  assert.ok(art.every((name) => ['lighthouse', 'harbor', 'sea', 'summit', 'bog', 'oven', 'pottery', 'desk', 'meadow', 'stars'].includes(name)));
  assert.ok(new Set(art).size > 1);
});

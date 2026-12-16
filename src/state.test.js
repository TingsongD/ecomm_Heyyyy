import test from 'node:test';
import assert from 'node:assert/strict';
import { typingOf, closeTopLayer } from './state.js';

test('typing follows the refreshed list, so a reply that landed while away clears it', () => {
  assert.deepEqual(typingOf([{ id: 1, replying: true }, { id: 2, replying: false }]), { 1: true });
  assert.deepEqual(typingOf([{ id: 1, replying: false }]), {});
});

test("Android's Back closes the picture viewer first, then a dialog", () => {
  globalThis.KeyboardEvent ??= class extends Event { constructor(type, init) { super(type, init); this.key = init?.key; } };
  const done = [];
  const fake = (els) => ({ querySelector: (sel) => els[sel] || null });
  const close = { click: () => done.push('viewer') };
  const dialog = { dispatchEvent: (e) => done.push(`dialog:${e.key}`) };

  assert.equal(closeTopLayer(fake({ '.viewer-close': close, '.overlay': dialog })), true);
  assert.deepEqual(done, ['viewer']);
  assert.equal(closeTopLayer(fake({ '.overlay': dialog })), true);
  assert.deepEqual(done, ['viewer', 'dialog:Escape']);
  assert.equal(closeTopLayer(fake({})), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { outbox, readQueue } from './outbox.js';
import { credentials } from './credentials.js';

test('a queued message remembers permission across reload and interleaved sends', async () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k), setItem: (k,v) => data.set(k,v), removeItem: (k) => data.delete(k) };
  const box = outbox(storage, 3);
  const legacy = readQueue('a plain message');
  assert.equal(legacy.aiEpoch, null);
  const queued = readQueue(JSON.stringify({ version: 1, text: 'please wait', aiEpoch: 2 }));
  const first = await box.prepare(queued);
  const other = await box.prepare({ text: 'a different message', aiEpoch: 4 });
  box.forget(other.requestId);
  const reopened = outbox(storage, 3);
  assert.deepEqual(await reopened.prepare({ text: queued.text, aiEpoch: 5 }), first);
  assert.equal(first.aiEpoch, 2);
  reopened.forget(first.requestId);
  assert.notEqual((await reopened.prepare(queued)).requestId, first.requestId);
  const upload = await box.prepare({ image: 'raw image', aiEpoch: null });
  assert.equal((await reopened.prepare({ image: 'raw image', aiEpoch: 1 })).requestId, upload.requestId);
  assert.equal(JSON.stringify(box.list()).includes('raw image'), false);
  assert.deepEqual(outbox(storage, 4).list(), []);
});

test('native tokens survive read, write and verification failures and process restart', async () => {
  let stored = 'prior';
  const prefs = { get: async () => ({ value: stored }), set: async () => { throw Error('write failed'); } };
  const Preferences = new Proxy(prefs, {
    get(target, prop) {
      assert.notEqual(prop, 'then', 'never pass a Capacitor proxy to promise resolution');
      return target[prop];
    },
  });
  const loadModule = async () => ({ Preferences });
  const session = credentials(loadModule);
  await session.load();
  await assert.rejects(session.save('next'), /write failed/);
  prefs.set = async () => {};
  await assert.rejects(session.save('next'), /could not be saved/);
  const get = prefs.get;
  prefs.get = async () => { throw Error('read failed'); };
  await assert.rejects(session.load(), /read failed/);
  assert.equal(session.headers().Authorization, 'Bearer prior');
  prefs.get = get;
  prefs.set = async ({ value }) => { stored = value; };
  await session.save('next');
  const restarted = credentials(loadModule);
  await restarted.load();
  assert.equal(restarted.headers().Authorization, 'Bearer next');
  prefs.remove = async () => { stored = null; };
  await restarted.clear();
  await session.load();
  assert.deepEqual(session.headers(), {});
});

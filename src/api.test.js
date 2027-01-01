import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyStartupError, createApi, createStartController, shouldAutoRetryOnline } from './api-client.js';
import { credentials } from './credentials.js';

function mockResponse({ status = 200, headers = {}, json = async () => ({ ok: true }) } = {}) {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => map.get(k.toLowerCase()) ?? null },
    json,
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('normal token flow persists X-WL-Token before resolving and sends auth headers', async () => {
  const order = [];
  let saved = null;
  const api = createApi({
    apiBase: 'https://example.test',
    getAuthHeaders: () => (saved ? { Authorization: `Bearer ${saved}` } : {}),
    persistToken: async (t) => { order.push('save'); saved = t; },
    fetchImpl: async (url, init) => {
      order.push(`fetch:${url}:${init.headers.Authorization || 'none'}`);
      return mockResponse({
        headers: { 'X-WL-Token': 'tok-1' },
        json: async () => { order.push('json'); return { ok: true }; },
      });
    },
    dispatchRefresh: () => order.push('refresh'),
  });
  const res = await api('/me');
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(order, ['fetch:https://example.test/api/me:none', 'save', 'json']);
});

test('save rejection and read-back mismatch throw safe non-offline persistenceError without retry advice or token leak', async () => {
  const secret = 'wl-secret-token-value';
  const prefs = { get: async () => ({ value: 'stale' }), set: async () => {} };
  const session = credentials(async () => ({ Preferences: prefs }));
  const api = createApi({
    persistToken: (t) => session.save(t),
    fetchImpl: async () => mockResponse({ headers: { 'X-WL-Token': secret } }),
    dispatchRefresh: () => {},
  });
  await assert.rejects(api('/me'), (err) => {
    assert.equal(err.persistenceError, true);
    assert.equal(err.offline, false);
    assert.equal(err.message.includes(secret), false);
    assert.equal(/try again/i.test(err.message), false);
    assert.equal(err.message, 'Sign-in could not be saved on this device.');
    return true;
  });

  const apiReject = createApi({
    persistToken: async () => { throw new Error(`raw plugin error ${secret}`); },
    fetchImpl: async () => mockResponse({ headers: { 'X-WL-Token': secret } }),
    dispatchRefresh: () => {},
  });
  await assert.rejects(apiReject('/me'), (err) => {
    assert.equal(err.persistenceError, true);
    assert.equal(err.offline, false);
    assert.equal(err.message.includes(secret), false);
    assert.equal(err.message.includes('raw plugin error'), false);
    return true;
  });
});

test('network failure, timeout, and throwing header accessor are labeled offline', async () => {
  const netApi = createApi({
    fetchImpl: async () => { throw new TypeError('fetch failed'); },
    dispatchRefresh: () => {},
  });
  await assert.rejects(netApi('/me'), (err) => err.offline === true && /Could not reach/.test(err.message));

  const timeoutApi = createApi({
    fetchImpl: async () => { const e = new Error('timed out'); e.name = 'TimeoutError'; throw e; },
    dispatchRefresh: () => {},
  });
  await assert.rejects(timeoutApi('/me'), (err) => err.offline === true && /taking too long/.test(err.message));

  const badHeaderApi = createApi({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => { throw new Error('header accessor failed'); } },
      json: async () => ({ ok: true }),
    }),
    dispatchRefresh: () => {},
  });
  await assert.rejects(badHeaderApi('/me'), (err) => err.offline === true && err.persistenceError !== true);
});

test('malformed JSON returns empty object on 200 and generic error on HTTP failure', async () => {
  const okApi = createApi({
    fetchImpl: async () => mockResponse({ status: 200, json: async () => { throw new SyntaxError('bad json'); } }),
    dispatchRefresh: () => {},
  });
  assert.deepEqual(await okApi('/ping'), {});

  const errApi = createApi({
    fetchImpl: async () => mockResponse({ status: 500, json: async () => { throw new SyntaxError('bad json'); } }),
    dispatchRefresh: () => {},
  });
  await assert.rejects(errApi('/ping'), (err) => err.status === 500 && err.refused === false && err.message === 'Something went wrong.');
});

test('HTTP 401/409/ageHold dispatch wl-refresh except on /me and /profile', async () => {
  let refreshes = 0;
  const make = (status, body) => createApi({
    fetchImpl: async () => mockResponse({ status, json: async () => body }),
    dispatchRefresh: () => { refreshes += 1; },
  });
  await assert.rejects(make(401, { error: 'Expired' })('/matches'), (e) => e.status === 401 && e.refused === true);
  await assert.rejects(make(409, { error: 'Stale' })('/onboarding', {}), (e) => e.status === 409);
  await assert.rejects(make(403, { ageHold: true, error: 'Paused' })('/matches'), (e) => e.status === 403);
  assert.equal(refreshes, 3);

  await assert.rejects(make(401, { error: 'Expired' })('/me'), (e) => e.status === 401);
  await assert.rejects(make(401, { error: 'Expired' })('/profile'), (e) => e.status === 401);
  assert.equal(refreshes, 3);
});

test('single-flight start controller issues only one /me under overlapping triggers and releases on completion', async () => {
  const d1 = deferred();
  let calls = 0;
  const ctrl = createStartController();
  const api = createApi({
    fetchImpl: async () => { calls += 1; return d1.promise; },
    dispatchRefresh: () => {},
  });
  const first = ctrl.run(() => api('/me'));
  assert.equal(ctrl.isInFlight(), true);
  assert.equal(ctrl.run(() => api('/me')), false);
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(ctrl.isInFlight(), true);
  assert.equal(ctrl.run(() => api('/me')), false);
  d1.resolve(mockResponse({ json: async () => ({ me: { onboarded: false } }) }));
  await first;
  assert.equal(ctrl.isInFlight(), false);
  assert.equal(ctrl.isStorageLocked(), false);
});

test('onError runs before inFlight release so a subsequent successful start cannot be clobbered, and storage lock takes precedence', async () => {
  assert.equal(classifyStartupError({ persistenceError: true, status: 401 }), 'storage');

  const ctrl = createStartController();
  let offlineState = false;
  const d1 = deferred();
  const r1 = ctrl.run(async () => {
    offlineState = false;
    await d1.promise;
  }, (e) => {
    assert.equal(ctrl.isInFlight(), true);
    offlineState = classifyStartupError(e);
  });
  d1.reject(new TypeError('offline'));
  await r1;
  assert.equal(offlineState, true);
  assert.equal(ctrl.isInFlight(), false);

  const r2 = ctrl.run(async () => {
    offlineState = false;
  }, (e) => { offlineState = classifyStartupError(e); });
  await r2;
  assert.equal(offlineState, false);

  const dStore = deferred();
  let storeCalls = 0;
  const storeApi = createApi({
    persistToken: async () => { throw new Error('disk full'); },
    fetchImpl: async () => { storeCalls += 1; return dStore.promise; },
    dispatchRefresh: () => {},
  });
  const r3 = ctrl.run(() => storeApi('/me'), (e) => {
    assert.equal(ctrl.isStorageLocked(), true);
    assert.equal(ctrl.isInFlight(), true);
    offlineState = classifyStartupError(e);
  });
  dStore.resolve(mockResponse({ headers: { 'X-WL-Token': 'tok-secret' } }));
  await r3;
  assert.equal(offlineState, 'storage');
  assert.equal(ctrl.isInFlight(), false);
  assert.equal(ctrl.isStorageLocked(), true);
  assert.equal(ctrl.run(() => storeApi('/me')), false);
  assert.equal(storeCalls, 1);

  assert.equal(shouldAutoRetryOnline(true), true);
  assert.equal(shouldAutoRetryOnline('expired'), true);
  assert.equal(shouldAutoRetryOnline('storage'), false);
  assert.equal(shouldAutoRetryOnline(false), false);
});

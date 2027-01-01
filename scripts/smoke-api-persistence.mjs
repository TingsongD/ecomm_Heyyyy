// Draft-only browser integration test harness for aa8826e + api-persistence-v5.
// Uses only already-locked playwright-core + built dist/ over 127.0.0.1 (no external network).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';

const DIST_DIR = path.resolve(process.cwd(), 'dist');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function withTimeout(promise, ms, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`Timed out waiting for ${label}`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function startStubServer(handler) {
  let nextConnId = 0;
  const sockInfo = new WeakMap();
  const meConns = [];
  const server = http.createServer((req, res) => {
    let info = sockInfo.get(req.socket);
    if (!info) {
      nextConnId += 1;
      info = { id: nextConnId, reqs: 0 };
      sockInfo.set(req.socket, info);
    }
    info.reqs += 1;
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/me' && meConns.length < 4) {
      meConns.push(`${meConns.length + 1}:c${info.id}:${info.reqs > 1 ? 'reused' : 'fresh'}`);
    }
    if (url.pathname.startsWith('/api/')) return handler(req, res, url);
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const file = path.join(DIST_DIR, rel);
    if (!file.startsWith(DIST_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    getMeConnsSummary: () => (meConns.length ? meConns.join(',') : 'none'),
    close: async () => {
      server.closeAllConnections?.();
      await withTimeout(new Promise((r) => server.close(r)), 2000, 'stub server close').catch(() => {});
    },
  })));
}

async function openIsolatedPage(browser, { failSet = false } = {}) {
  const context = await browser.newContext();
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  let pageErrorCount = 0;
  let pwMeRequests = 0;
  page.on('pageerror', () => { pageErrorCount += 1; });
  page.on('request', (req) => {
    try {
      if (new URL(req.url()).pathname === '/api/me') pwMeRequests += 1;
    } catch {}
  });
  await page.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('http://127.0.0.1:') || u.startsWith('data:') || u.startsWith('blob:')) {
      return route.continue();
    }
    return route.abort();
  });
  // Verified against locked @capacitor/core@9.2.0 (package/dist/index.js):
  // - getPlatform() reads win.CapacitorCustomPlatform.name -> 'ios' (isNativePlatform() === true)
  // - getPluginHeader('Preferences') reads win.Capacitor.PluginHeaders
  // - createPluginMethod routes rtype:'promise' methods to cap.nativePromise(pluginName, prop, options)
  await page.addInitScript(({ failSet }) => {
    window.__diagFetchMe = 0;
    const origFetch = window.fetch.bind(window);
    window.fetch = function wrappedFetch(...args) {
      try {
        const input = args[0];
        const raw = typeof input === 'string'
          ? input
          : (input instanceof URL ? input.href : (input && typeof input.url === 'string' ? input.url : ''));
        if (raw && new URL(raw, window.location.href).pathname === '/api/me') {
          window.__diagFetchMe += 1;
        }
      } catch {}
      return origFetch(...args);
    };
    const store = new Map();
    const calls = { get: [], set: [], remove: [], nativePromiseCount: 0 };
    window.__prefsCalls = calls;
    const prefs = {
      get: async ({ key }) => {
        calls.get.push(key);
        return { value: store.has(key) ? store.get(key) : null };
      },
      set: async ({ key, value }) => {
        calls.set.push({ key, value });
        if (failSet) throw new Error('synthetic disk full');
        store.set(key, value);
      },
      remove: async ({ key }) => {
        calls.remove.push(key);
        store.delete(key);
      },
    };
    window.CapacitorCustomPlatform = { name: 'ios' };
    window.Capacitor = {
      PluginHeaders: [
        {
          name: 'Preferences',
          methods: [
            { name: 'get', rtype: 'promise' },
            { name: 'set', rtype: 'promise' },
            { name: 'remove', rtype: 'promise' },
          ],
        },
      ],
      nativePromise: async (pluginName, methodName, options) => {
        if (pluginName === 'Preferences' && typeof prefs[methodName] === 'function') {
          calls.nativePromiseCount += 1;
          return prefs[methodName](options || {});
        }
        throw new Error(`Unstubbed native plugin method: ${pluginName}.${methodName}`);
      },
    };
  }, { failSet });
  return {
    context,
    page,
    getPageErrorCount: () => pageErrorCount,
    getPwMeRequests: () => pwMeRequests,
  };
}

async function logBoundedFailureDiag(stage, page, serverMeCalls, server, opened) {
  let uiState = 'eval_error';
  let getCount = -1;
  let setCount = -1;
  let removeCount = -1;
  let fetchMe = -1;
  let bridgeRouted = 'unknown';
  try {
    const snap = await withTimeout(page.evaluate(() => {
      const c = window.__prefsCalls || { get: [], set: [], remove: [], nativePromiseCount: 0 };
      const text = document.body ? document.body.innerText : '';
      let state = 'other';
      if (text.includes('Sign-in could not be saved')) state = 'storage_heading';
      else if (text.includes('Could not read your saved sign-in')) state = 'restore_failed';
      else if (text.includes("Can't reach Wavelength")) state = 'offline_heading';
      else if (text.includes('Sign-in unavailable')) state = 'expired_heading';
      else if (text.includes("Let's go")) state = 'onboarding';
      return {
        state,
        fetchMe: typeof window.__diagFetchMe === 'number' ? window.__diagFetchMe : -1,
        getCount: c.get.length,
        setCount: c.set.length,
        removeCount: c.remove.length,
        bridgeRouted: c.nativePromiseCount > 0 ? 'native_promise' : 'not_routed',
      };
    }), 2000, 'failure diag');
    uiState = snap.state;
    fetchMe = snap.fetchMe;
    getCount = snap.getCount;
    setCount = snap.setCount;
    removeCount = snap.removeCount;
    bridgeRouted = snap.bridgeRouted;
  } catch {}
  const errCount = opened.getPageErrorCount();
  const pwMe = opened.getPwMeRequests();
  console.error(
    `smoke_diag stage=${stage} fetch_me=${fetchMe} pw_me=${pwMe} server_me=${serverMeCalls} ` +
    `me_conns=${server.getMeConnsSummary()} prefs_get=${getCount} prefs_set=${setCount} ` +
    `prefs_remove=${removeCount} bridge_routed=${bridgeRouted} ui_state=${uiState} ` +
    `page_error_count=${errCount} page_error_seen=${errCount > 0 ? 'yes' : 'no'}`
  );
}

async function runInstrumentationControl(browser) {
  let ctrlServerMe = 0;
  const sc = await startStubServer((req, res, url) => {
    if (url.pathname === '/api/me') {
      ctrlServerMe += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (url.pathname === '/api/ctrl-blank') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><html><body>ctrl</body></html>');
    }
    res.writeHead(404);
    res.end();
  });
  let cc;
  try {
    const opened = await openIsolatedPage(browser, { failSet: false });
    cc = opened.context;
    const pc = opened.page;
    const navRes = await pc.goto(`${sc.baseUrl}/api/ctrl-blank`);
    assert.ok(navRes && navRes.status() === 200, 'calibration control navigation must return HTTP 200');
    assert.ok((navRes.headers()['content-type'] || '').includes('text/html'), 'calibration control navigation must return HTML');
    assert.equal(new URL(pc.url()).origin, sc.baseUrl, 'calibration control must stay same-origin');
    await pc.evaluate(async () => {
      await fetch('/api/me');
      await fetch(new Request('/api/me'));
    });
    const fetchMe = await pc.evaluate(() => window.__diagFetchMe);
    assert.equal(fetchMe, 2, 'calibration control must count string and Request fetch(/api/me)');
    assert.equal(opened.getPwMeRequests(), 2, 'calibration control must count Playwright logical /api/me requests');
    assert.equal(ctrlServerMe, 2, 'calibration control must count server /api/me arrivals');
  } finally {
    await closeQuiet(() => cc?.close());
    await closeQuiet(() => sc.close());
  }
}

async function installFirstMeAbortRoute(page, expectedOrigin) {
  const stats = { aborted: 0, forwarded: 0, unexpectedMethod: 0 };
  await page.route('**/*', (route) => {
    const req = route.request();
    let parsed;
    try { parsed = new URL(req.url()); } catch { return route.fallback(); }
    if (parsed.origin !== expectedOrigin || parsed.pathname !== '/api/me') {
      return route.fallback();
    }
    if (req.method() !== 'GET') {
      stats.unexpectedMethod += 1;
      return route.abort('failed');
    }
    if (stats.aborted === 0) {
      stats.aborted += 1;
      return route.abort('failed');
    }
    stats.forwarded += 1;
    return route.fallback();
  });
  return stats;
}

async function runAbortRouteControl(browser) {
  let ctrlServerMe = 0;
  let otherHits = 0;
  const sc = await startStubServer((req, res, url) => {
    if (url.pathname === '/api/ctrl-blank') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><html><body>ctrl-abort</body></html>');
    }
    if (url.pathname === '/api/other') {
      otherHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ other: true }));
    }
    if (url.pathname === '/api/me') {
      ctrlServerMe += 1;
      if (ctrlServerMe === 1) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true }));
      }
      res.writeHead(500);
      return res.end();
    }
    res.writeHead(404);
    res.end();
  });
  let cc;
  try {
    const opened = await openIsolatedPage(browser, { failSet: false });
    cc = opened.context;
    const pc = opened.page;
    const navRes = await pc.goto(`${sc.baseUrl}/api/ctrl-blank`);
    assert.ok(navRes && navRes.status() === 200, 'abort control navigation must return HTTP 200');
    assert.ok((navRes.headers()['content-type'] || '').includes('text/html'), 'abort control navigation must return HTML');
    assert.equal(new URL(pc.url()).origin, sc.baseUrl, 'abort control must stay same-origin');
    const routeStats = await installFirstMeAbortRoute(pc, sc.baseUrl);
    const firstRejected = await pc.evaluate(async () => {
      try { await fetch('/api/me'); return false; } catch { return true; }
    });
    assert.equal(firstRejected, true, 'abort control: first GET /api/me must reject at fetch layer');
    assert.equal(routeStats.aborted, 1);
    assert.equal(routeStats.forwarded, 0);
    assert.equal(ctrlServerMe, 0, 'abort control: first aborted /api/me must not reach server');
    const secondStatus = await pc.evaluate(async () => (await fetch('/api/me')).status);
    assert.equal(secondStatus, 200, 'abort control: second GET /api/me must forward and return 200');
    assert.equal(routeStats.forwarded, 1);
    assert.equal(ctrlServerMe, 1);
    const otherStatus = await pc.evaluate(async () => (await fetch('/api/other')).status);
    assert.equal(otherStatus, 200, 'abort control: unmatched /api/other must bypass abort route');
    assert.equal(otherHits, 1);
    assert.equal(routeStats.aborted, 1);
    assert.equal(routeStats.forwarded, 1);
    const thirdStatus = await pc.evaluate(async () => (await fetch('/api/me')).status);
    assert.equal(thirdStatus, 500, 'abort control: extra GET /api/me must receive 500');
    assert.equal(ctrlServerMe, 2);
    assert.equal(routeStats.unexpectedMethod, 0);
  } finally {
    await closeQuiet(() => cc?.close());
    await closeQuiet(() => sc.close());
  }
}

async function closeQuiet(fn) {
  try { await fn(); } catch {}
}

async function main() {
  const args = ['--disable-dev-shm-usage'];
  const launchOpts = { headless: true, chromiumSandbox: true, args };
  if (process.env.CHROMIUM_PATH) launchOpts.executablePath = process.env.CHROMIUM_PATH;
  const browser = await chromium.launch(launchOpts);
  try {
    // 0. Non-vacuous calibration control for fetch / Playwright / server telemetry (isolated context & server)
    await runInstrumentationControl(browser);
    await runAbortRouteControl(browser);

    // 1. Storage failure screen, loud Preferences.set assertion, & no online auto-retry
    let meCalls = 0;
    const secret = 'tok-synthetic-secret-value';
    const s1 = await startStubServer((req, res, url) => {
      if (url.pathname === '/api/me') {
        meCalls += 1;
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-WL-Token': secret });
        return res.end(JSON.stringify({ me: { onboarded: false, playerId: 'p1', wallet: { now: Date.now() } }, interests: [], rules: { regenMs: 60000 } }));
      }
      res.writeHead(404);
      res.end();
    });
    let c1;
    try {
      const opened = await openIsolatedPage(browser, { failSet: true });
      c1 = opened.context;
      const p1 = opened.page;
      try {
        await p1.goto(s1.baseUrl);
        await p1.getByRole('heading', { name: 'Sign-in could not be saved' }).waitFor();
        const prefsCalls = await p1.evaluate(() => window.__prefsCalls);
        assert.equal(prefsCalls.nativePromiseCount >= 2, true, 'Preferences get/set must route through nativePromise');
        assert.equal(prefsCalls.set.length, 1, 'real saveToken -> Preferences.set path must be called');
        assert.deepEqual(prefsCalls.set[0], { key: 'wl-token', value: secret });
        assert.equal(await p1.getByRole('button', { name: 'Try again' }).count(), 0);
        assert.equal(await p1.getByRole('button', { name: 'Start a separate profile' }).count(), 0);
        const text = await p1.locator('main').innerText();
        assert.equal(text.includes(secret), false);
        assert.equal(text.includes('synthetic disk full'), false);
        await p1.evaluate(() => new Promise((r) => {
          window.dispatchEvent(new Event('online'));
          requestAnimationFrame(() => setTimeout(r, 100));
        }));
        assert.equal(meCalls, 1);
      } catch (err) {
        await logBoundedFailureDiag('scenario1', p1, meCalls, s1, opened);
        throw err;
      }
    } finally {
      await closeQuiet(() => c1?.close());
      await closeQuiet(() => s1.close());
    }

    // 2. Non-vacuous overlapping start() triggers with deterministic fetch-level first-abort & gated retry
    let meCalls2 = 0;
    let releaseRetry = null;
    const retryArrived2 = deferred();
    const s2 = await startStubServer((req, res, url) => {
      if (url.pathname === '/api/me') {
        meCalls2 += 1;
        if (meCalls2 === 1) {
          retryArrived2.resolve();
          releaseRetry = () => {
            if (!res.writableEnded) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ me: { onboarded: false, playerId: 'p2', wallet: { now: Date.now() } }, interests: [], rules: { regenMs: 60000 } }));
            }
          };
          return;
        }
        res.writeHead(500);
        return res.end();
      }
      res.writeHead(404);
      res.end();
    });
    let c2;
    try {
      const opened = await openIsolatedPage(browser, { failSet: false });
      c2 = opened.context;
      const p2 = opened.page;
      const routeStats = await installFirstMeAbortRoute(p2, s2.baseUrl);
      try {
        await p2.goto(s2.baseUrl);
        await p2.getByRole('heading', { name: "Can't reach Wavelength" }).waitFor();
        assert.equal(routeStats.aborted, 1, 'initial GET /api/me must be aborted at fetch layer');
        assert.equal(routeStats.forwarded, 0);
        assert.equal(routeStats.unexpectedMethod, 0);
        assert.equal(meCalls2, 0, 'aborted initial /api/me must not reach server');
        assert.equal(await p2.evaluate(() => window.__diagFetchMe), 1);
        await p2.evaluate(() => {
          const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === 'Try again');
          btn.click();
          btn.click();
          window.dispatchEvent(new Event('online'));
        });
        await withTimeout(retryArrived2.promise, 5000, 'retry /api/me arrival');
        await p2.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 100))));
        assert.equal(routeStats.aborted, 1);
        assert.equal(routeStats.forwarded, 1, 'single-flight guard must forward exactly one retry /me');
        assert.equal(routeStats.unexpectedMethod, 0);
        assert.equal(meCalls2, 1, 'single-flight guard must allow exactly one retry /me at server');
        releaseRetry?.();
        await p2.getByRole('button', { name: "Let's go" }).waitFor();
        assert.equal(meCalls2, 1, 'no extra /me after onboarding');
        assert.equal(routeStats.forwarded, 1);
        assert.equal(routeStats.unexpectedMethod, 0);
      } catch (err) {
        await logBoundedFailureDiag('scenario2', p2, meCalls2, s2, opened);
        throw err;
      }
    } finally {
      releaseRetry?.();
      await closeQuiet(() => c2?.close());
      await closeQuiet(() => s2.close());
    }

    // 3. Preserved 401 expired screen + controls + deterministic online retry arrival
    let meCalls3 = 0;
    const retryArrived = deferred();
    const s3 = await startStubServer((req, res, url) => {
      if (url.pathname === '/api/me') {
        meCalls3 += 1;
        if (meCalls3 === 2) retryArrived.resolve();
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Expired' }));
      }
      res.writeHead(404);
      res.end();
    });
    let c3;
    try {
      const opened = await openIsolatedPage(browser, { failSet: false });
      c3 = opened.context;
      const p3 = opened.page;
      try {
        await p3.goto(s3.baseUrl);
        await p3.getByRole('heading', { name: 'Sign-in unavailable' }).waitFor();
        assert.equal(await p3.getByRole('button', { name: 'Try again' }).count(), 1);
        assert.equal(await p3.getByRole('button', { name: 'Start a separate profile' }).count(), 1);
        await p3.evaluate(() => window.dispatchEvent(new Event('online')));
        await withTimeout(retryArrived.promise, 5000, 'expired online retry /api/me');
        assert.equal(meCalls3, 2);
      } catch (err) {
        await logBoundedFailureDiag('scenario3', p3, meCalls3, s3, opened);
        throw err;
      }
    } finally {
      await closeQuiet(() => c3?.close());
      await closeQuiet(() => s3.close());
    }
  } finally {
    await closeQuiet(() => browser.close());
  }
}

main();

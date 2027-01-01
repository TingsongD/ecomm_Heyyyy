import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openDb } from './db.js';
import { createApp, parseTrustProxy } from './app.js';
import { parseAppOrigins } from './mobile.js';

async function startServer(opts = {}) {
  const db = openDb(':memory:');
  const app = createApp(db, {
    pace: 0,
    ai: null,
    push: null,
    adminPassword: 'secret-pass',
    trustProxy: false,
    nodeEnv: 'test',
    appOrigins: '',
    ...opts,
  });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
    });
  } catch (err) {
    db.close();
    throw err;
  }
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    app,
    db,
    base,
    close: () => new Promise((resolve, reject) => {
      server.close((err) => {
        db.close();
        if (err) reject(err);
        else resolve();
      });
      server.closeAllConnections();
    }),
  };
}

test('CORS: production allows Capacitor origins and denies http://localhost, ionic://localhost, wildcards, and unknown origins', async () => {
  const parsed = parseAppOrigins('*, https://extra.example, https://bad.example/path, javascript:alert(1)', { nodeEnv: 'production' });
  assert.equal(parsed.has('capacitor://localhost'), true);
  assert.equal(parsed.has('https://localhost'), true);
  assert.equal(parsed.has('https://extra.example'), true);
  assert.equal(parsed.has('http://localhost'), false);
  assert.equal(parsed.has('ionic://localhost'), false);
  assert.equal(parsed.has('*'), false);
  assert.equal(parsed.has('https://bad.example/path'), false);

  const srv = await startServer({ nodeEnv: 'production', appOrigins: '*, https://extra.example' });
  try {
    for (const origin of ['capacitor://localhost', 'https://localhost', 'https://extra.example']) {
      const pre = await fetch(`${srv.base}/api/me`, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' },
      });
      assert.equal(pre.status, 204, `preflight should allow ${origin}`);
      assert.equal(pre.headers.get('access-control-allow-origin'), origin);
      assert.match(pre.headers.get('vary') || '', /Origin/i);
    }

    for (const origin of ['http://localhost', 'ionic://localhost', 'https://evil.example', 'null']) {
      const pre = await fetch(`${srv.base}/api/me`, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' },
      });
      assert.equal(pre.status, 403, `preflight should deny ${origin} in production`);
      assert.equal(pre.headers.get('access-control-allow-origin'), null);
      assert.match(pre.headers.get('vary') || '', /Origin/i);

      const get = await fetch(`${srv.base}/api/me`, { headers: { Origin: origin } });
      assert.equal(get.headers.get('access-control-allow-origin'), null);
      assert.equal(get.headers.get('access-control-expose-headers'), null);
      assert.equal(get.headers.get('x-wl-token'), null);
    }
  } finally {
    await srv.close();
  }
});

test('CORS: non-production preserves http://localhost for dev and CI smoke flows', async () => {
  const srv = await startServer({ nodeEnv: 'development' });
  try {
    const pre = await fetch(`${srv.base}/api/me`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost', 'Access-Control-Request-Method': 'GET' },
    });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'http://localhost');

    const denied = await fetch(`${srv.base}/api/me`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' },
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  } finally {
    await srv.close();
  }
});

test('CORS: APP_ORIGINS normalizes valid casing and default ports, tightens custom schemes, and rejects unsafe entries', () => {
  const parsed = parseAppOrigins([
    'HTTPS://App.Example.com',
    'https://DefaultPort.Example.com:443',
    'HTTP://Dev.Example.com:80',
    'https://CustomPort.Example.com:8443',
    'CAPACITOR://App.Local',
    'ionic://App.Local:8080',
    '*',
    'null',
    'https://user:pass@cred.example.com',
    'https://slash.example.com/',
    'https://path.example.com/path',
    'https://query.example.com?a=1',
    'https://frag.example.com#frag',
    'https://backslash.example.com\\path',
    'capacitor://..',
    'capacitor://.localhost',
    'capacitor://localhost.',
    'capacitor://-bad',
    'capacitor://localhost:0',
    'capacitor://localhost:080',
    'capacitor://localhost:99999',
    'capacitor://localhost/path',
    'javascript:alert(1)',
  ].join(', '), { nodeEnv: 'production' });

  assert.equal(parsed.has('https://app.example.com'), true);
  assert.equal(parsed.has('https://defaultport.example.com'), true);
  assert.equal(parsed.has('http://dev.example.com'), true);
  assert.equal(parsed.has('https://customport.example.com:8443'), true);
  assert.equal(parsed.has('capacitor://app.local'), true);
  assert.equal(parsed.has('ionic://app.local:8080'), true);

  for (const rejected of [
    '*',
    'null',
    'https://user:pass@cred.example.com',
    'https://cred.example.com',
    'https://slash.example.com/',
    'https://slash.example.com',
    'https://path.example.com/path',
    'https://path.example.com',
    'https://query.example.com?a=1',
    'https://query.example.com',
    'https://frag.example.com#frag',
    'https://frag.example.com',
    'https://backslash.example.com\\path',
    'https://backslash.example.com',
    'capacitor://..',
    'capacitor://.localhost',
    'capacitor://localhost.',
    'capacitor://-bad',
    'capacitor://localhost:0',
    'capacitor://localhost:080',
    'capacitor://localhost:99999',
    'capacitor://localhost/path',
    'javascript:alert(1)',
  ]) {
    assert.equal(parsed.has(rejected), false, `must reject ${rejected}`);
  }
});

test('CORS: no-Origin requests to /privacy and /terms emit Vary: Origin and no Access-Control-Allow-Origin', async () => {
  const srv = await startServer({ nodeEnv: 'production' });
  try {
    for (const path of ['/privacy', '/terms']) {
      const res = await fetch(`${srv.base}${path}`);
      assert.match(res.headers.get('vary') || '', /Origin/i, `${path} must emit Vary: Origin`);
      assert.equal(res.headers.get('access-control-allow-origin'), null, `${path} must not emit ACAO without Origin`);
    }
  } finally {
    await srv.close();
  }
});

test('TRUST_PROXY parser requires explicit operator topology and rejects wildcards, negative, and non-safe hop counts', () => {
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy(''), false);
  assert.equal(parseTrustProxy(0), false);
  assert.equal(parseTrustProxy('0'), false);
  assert.equal(parseTrustProxy('00'), false);
  assert.equal(parseTrustProxy('false'), false);
  assert.equal(parseTrustProxy('off'), false);
  assert.equal(parseTrustProxy('OFF'), false);
  assert.equal(parseTrustProxy(1), 1);
  assert.equal(parseTrustProxy('1'), 1);
  assert.equal(parseTrustProxy('2'), 2);
  assert.equal(parseTrustProxy('loopback'), 'loopback');
  assert.throws(() => parseTrustProxy(true), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy('true'), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy('*'), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy(-1), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy('-1'), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy('-5'), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy(1.5), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy(Number.MAX_SAFE_INTEGER + 1), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy(Infinity), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy(-Infinity), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy(NaN), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy('9007199254740992'), /TRUST_PROXY/);
  assert.throws(() => parseTrustProxy('9'.repeat(400)), /TRUST_PROXY/);
});

test('Proxy: untrusted direct client cannot spoof X-Forwarded-Proto or X-Forwarded-For when TRUST_PROXY is unset', async () => {
  const srv = await startServer({ trustProxy: false });
  try {
    const res = await fetch(`${srv.base}/api/me`, {
      headers: {
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': '203.0.113.55',
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('strict-transport-security'), null, 'must not emit HSTS from spoofed X-Forwarded-Proto');
    const cookie = res.headers.get('set-cookie') || '';
    assert.doesNotMatch(cookie, /;\s*Secure\b/i, 'must not mark wl_uid Secure from spoofed X-Forwarded-Proto');

    const login = await fetch(`${srv.base}/admin-api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': '203.0.113.55',
      },
      body: JSON.stringify({ password: 'secret-pass' }),
    });
    assert.equal(login.status, 200);
    const adminCookie = login.headers.get('set-cookie') || '';
    assert.doesNotMatch(adminCookie, /;\s*Secure\b/i, 'must not mark wl_admin Secure from spoofed X-Forwarded-Proto');

    // Spoofing distinct X-Forwarded-For headers must not bypass per-IP admin login rate limiting.
    for (let i = 0; i < 10; i += 1) {
      const bad = await fetch(`${srv.base}/admin-api/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `198.51.100.${i + 1}`,
        },
        body: JSON.stringify({ password: 'wrong' }),
      });
      assert.equal(bad.status, 401);
    }
    const blocked = await fetch(`${srv.base}/admin-api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.250',
      },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(blocked.status, 429, 'forged X-Forwarded-For must not evade rate limit when TRUST_PROXY is unset');
  } finally {
    await srv.close();
  }
});

test('Proxy: TRUST_PROXY=1 single-hop resolves rightmost IP, honors X-Forwarded-Proto, and isolates distinct client IPs', async () => {
  const srv = await startServer({ trustProxy: '1' });
  try {
    const res = await fetch(`${srv.base}/api/me`, {
      headers: {
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': '198.51.100.9, 203.0.113.10',
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('strict-transport-security'), 'max-age=15552000');
    assert.match(res.headers.get('set-cookie') || '', /;\s*Secure\b/i);

    // Exhaust the per-IP admin login limit for client 203.0.113.10 while varying the spoofed leftmost entry.
    for (let i = 0; i < 10; i += 1) {
      const bad = await fetch(`${srv.base}/admin-api/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `198.51.100.${i + 1}, 203.0.113.10`,
        },
        body: JSON.stringify({ password: 'wrong' }),
      });
      assert.equal(bad.status, 401);
    }
    const blocked = await fetch(`${srv.base}/admin-api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.250, 203.0.113.10',
      },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(blocked.status, 429);

    // A second distinct client IP behind the same proxy must not be locked out.
    const otherWrong = await fetch(`${srv.base}/admin-api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.20',
      },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(otherWrong.status, 401, 'distinct client IP must not share first client rate limit');

    const otherOk = await fetch(`${srv.base}/admin-api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': '203.0.113.20',
      },
      body: JSON.stringify({ password: 'secret-pass' }),
    });
    assert.equal(otherOk.status, 200);
    assert.match(otherOk.headers.get('set-cookie') || '', /;\s*Secure\b/i);
  } finally {
    await srv.close();
  }
});

test('Proxy: explicit TRUST_PROXY hop count honors X-Forwarded-Proto and resolves the verified hop IP', async () => {
  const srv = await startServer({ trustProxy: '2' });
  try {
    const res = await fetch(`${srv.base}/api/me`, {
      headers: {
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': '198.51.100.9, 203.0.113.10, 10.0.0.1',
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('strict-transport-security'), 'max-age=15552000');
    assert.match(res.headers.get('set-cookie') || '', /;\s*Secure\b/i);

    const login = await fetch(`${srv.base}/admin-api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': '198.51.100.9, 203.0.113.10, 10.0.0.1',
      },
      body: JSON.stringify({ password: 'secret-pass' }),
    });
    assert.equal(login.status, 200);
    assert.match(login.headers.get('set-cookie') || '', /;\s*Secure\b/i);

    // With TRUST_PROXY=2, the leftmost client-supplied entry is ignored; varying it while keeping
    // the verified second-from-right IP (203.0.113.77) constant still hits the per-IP limit.
    for (let i = 0; i < 10; i += 1) {
      const bad = await fetch(`${srv.base}/admin-api/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `198.51.100.${i + 1}, 203.0.113.77, 10.0.0.1`,
        },
        body: JSON.stringify({ password: 'wrong' }),
      });
      assert.equal(bad.status, 401);
    }
    const blocked = await fetch(`${srv.base}/admin-api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.250, 203.0.113.77, 10.0.0.1',
      },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(blocked.status, 429);
  } finally {
    await srv.close();
  }
});

test('iOS ATS: Release Info.plist disallows local networking while Debug Info-Debug.plist preserves simulator smoke access', async () => {
  const pbxproj = await readFile(new URL('../ios/App/App.xcodeproj/project.pbxproj', import.meta.url), 'utf8');
  const releasePlist = await readFile(new URL('../ios/App/App/Info.plist', import.meta.url), 'utf8');
  const debugPlist = await readFile(new URL('../ios/App/App/Info-Debug.plist', import.meta.url), 'utf8');

  const debugBlock = pbxproj.match(/504EC3171FED79650016851F \/\* Debug \*\/ = \{[\s\S]*?\n\t\t\};/);
  const releaseBlock = pbxproj.match(/504EC3181FED79650016851F \/\* Release \*\/ = \{[\s\S]*?\n\t\t\};/);
  assert.ok(debugBlock, 'App target Debug build configuration must exist');
  assert.ok(releaseBlock, 'App target Release build configuration must exist');
  assert.match(debugBlock[0], /INFOPLIST_FILE = "?App\/Info-Debug\.plist"?;/);
  assert.match(releaseBlock[0], /INFOPLIST_FILE = "?App\/Info\.plist"?;/);

  assert.doesNotMatch(releasePlist, /NSAppTransportSecurity/);
  assert.doesNotMatch(releasePlist, /NSAllowsLocalNetworking/);

  assert.match(debugPlist, /<key>NSAppTransportSecurity<\/key>[\s\S]*?<key>NSAllowsLocalNetworking<\/key>\s*<true\/>/);

  // Strip the ATS dict from Debug plist and ensure all other keys match Release plist.
  const debugWithoutAts = debugPlist.replace(/\t<key>NSAppTransportSecurity<\/key>\n\t<dict>[\s\S]*?\n\t<\/dict>\n/, '');
  assert.equal(debugWithoutAts, releasePlist, 'Info-Debug.plist and Info.plist must stay aligned outside NSAppTransportSecurity');
});

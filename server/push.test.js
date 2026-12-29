import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import http2 from 'node:http2';
import { apnsSender } from './push.js';

const KEY = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const sender = (key = KEY) => apnsSender({ APNS_KEY: key, APNS_KEY_ID: 'K', APNS_TEAM_ID: 'T', APNS_BUNDLE_ID: 'b' });

test('a push that cannot be sent to Apple is reported, and never stops the server', async (t) => {
  const { connect } = http2;
  let to = 'http://127.0.0.1:1';
  t.mock.method(http2, 'connect', () => connect(to));
  // Nothing answers at that address.
  const down = await sender().send('tok', { title: 'Juno', body: 'hi', data: {} });
  assert.deepEqual([down.ok, down.gone], [false, false]);
  // A key that is not a key.
  const bad = await sender('-----BEGIN PRIVATE KEY-----\nnope\n-----END PRIVATE KEY-----').send('tok', { title: 'Juno', body: 'hi', data: {} });
  assert.equal(bad.ok, false);

  // The connection ends in the middle of a request, and the next push opens a new one.
  let cut = true;
  const server = http2.createServer();
  const sessions = [];
  server.on('session', (s) => { sessions.push(s); s.on('error', () => {}); });
  server.on('stream', (stream) => {
    stream.on('error', () => {});
    if (cut) return sessions.at(-1).destroy();
    stream.respond({ ':status': 410 });
    return stream.end(JSON.stringify({ reason: 'Unregistered' }));
  });
  await new Promise((r) => server.listen(0, r));
  to = `http://127.0.0.1:${server.address().port}`;
  const apns = sender();
  try {
    assert.equal((await apns.send('tok', { title: 'Juno', body: 'hi', data: {} })).ok, false);
    cut = false;
    const gone = await apns.send('tok', { title: 'Juno', body: 'hi', data: { matchId: 1 } });
    assert.deepEqual([gone.ok, gone.gone, gone.status], [false, true, 410]);
  } finally { for (const s of sessions) s.destroy(); server.close(); }
});

test('an Apple push timeout retires that connection and a late error leaves its successor intact', async (t) => {
  const opened = [];
  t.mock.method(http2, 'connect', () => {
    const conn = new EventEmitter();
    opened.push(conn);
    conn.unref = () => {};
    conn.destroy = () => { conn.destroyed = true; };
    conn.request = () => {
      const req = new EventEmitter();
      req.setTimeout = (_, cb) => { req.timeout = cb; };
      req.end = () => {
        if (opened.length === 1) return req.timeout();
        req.emit('response', { ':status': 200 });
        req.emit('end');
      };
      return req;
    };
    return conn;
  });
  const apns = sender();
  const send = () => apns.send('token', { title: 'New message', body: 'Hi' });
  assert.equal((await send()).reason, 'timeout');
  assert.ok(opened[0].destroyed);
  assert.ok((await send()).ok);
  opened[0].emit('error', Error('late'));
  assert.ok((await send()).ok);
  assert.equal(opened.length, 2);
});

// Push notifications for the store apps: APNs for iPhone, Firebase Cloud Messaging for Android.
// Both are optional. Without their settings, nothing is sent and the apps work as before.
//
// iPhone (token-based APNs):
//   APNS_KEY        the .p8 key's contents, or a path to the file
//   APNS_KEY_ID     the key's ID          APNS_TEAM_ID  the Apple team ID
//   APNS_BUNDLE_ID  the app's bundle ID   APNS_SANDBOX=1 for development builds (TestFlight and the App Store use production)
// Android (FCM HTTP v1):
//   FCM_SERVICE_ACCOUNT  the Firebase service account JSON, or a path to the file
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const readSecret = (v) => (v && !v.trim().startsWith('{') && !v.includes('BEGIN') && fs.existsSync(v) ? fs.readFileSync(v, 'utf8') : v);

/** A signed JWT. ES256 for APNs, RS256 for Google. */
export function signJwt(header, claims, key) {
  const body = `${b64url(header)}.${b64url(claims)}`;
  const sig = crypto.sign('sha256', Buffer.from(body), header.alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key);
  return `${body}.${sig.toString('base64url')}`;
}

export function apnsSender(env = process.env) {
  const key = readSecret(env.APNS_KEY);
  if (!key || !env.APNS_KEY_ID || !env.APNS_TEAM_ID || !env.APNS_BUNDLE_ID) return null;
  const host = env.APNS_SANDBOX === '1' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
  let token = null;
  let session = null;
  const auth = () => {
    // Apple accepts a token for an hour and refuses one refreshed more often than every 20 minutes.
    if (!token || Date.now() - token.at > 40 * 60 * 1000) {
      token = { at: Date.now(), jwt: signJwt({ alg: 'ES256', kid: env.APNS_KEY_ID }, { iss: env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }, key) };
    }
    return token.jwt;
  };
  const connect = () => {
    if (!session || session.closed || session.destroyed) {
      session = http2.connect(host);
      const opened = session;
      const forget = () => { if (session === opened) session = null; };
      opened.on('error', forget);
      opened.on('close', forget);
      opened.on('goaway', forget);
      session.unref();
    }
    return session;
  };
  return {
    platform: 'ios',
    async send(deviceToken, { title, body, data, badge }) {
      const payload = JSON.stringify({ aps: { alert: { title, body }, sound: 'default', ...(badge != null ? { badge } : {}), 'thread-id': data?.matchId ? `chat-${data.matchId}` : undefined }, ...data });
      return new Promise((resolve) => {
        // Every failure resolves: a push that cannot be sent must never stop the server.
        const fail = (reason) => resolve({ ok: false, gone: false, reason });
        let req, connection;
        try {
          connection = connect();
          req = connection.request({
            ':method': 'POST', ':path': `/3/device/${deviceToken}`, authorization: `bearer ${auth()}`,
            'apns-topic': env.APNS_BUNDLE_ID, 'apns-push-type': 'alert', 'apns-priority': '10',
            'content-type': 'application/json',
          });
        } catch (e) {
          if (session === connection) session = null;
          connection?.destroy();
          return fail(e.message);
        }
        let status = 0;
        let text = '';
        req.on('response', (h) => { status = h[':status']; });
        req.on('data', (d) => { text += d; });
        req.on('end', () => {
          let reason = '';
          try { reason = text ? JSON.parse(text).reason : ''; } catch { reason = text.slice(0, 80); }
          // The token belongs to an app that was deleted or a different environment.
          resolve({ ok: status === 200, gone: status === 410 || ['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic'].includes(reason), status, reason });
        });
        req.on('error', (e) => fail(e.message));
        req.on('close', () => fail('closed'));
        req.setTimeout(10000, () => {
          fail('timeout');
          if (session === connection) session = null;
          connection.destroy();
        });
        req.end(payload);
      });
    },
  };
}

export function fcmSender(env = process.env, fetchImpl = fetch) {
  const raw = readSecret(env.FCM_SERVICE_ACCOUNT);
  if (!raw) return null;
  const account = JSON.parse(raw);
  let access = null;
  const auth = async () => {
    if (access && access.expires > Date.now() + 60000) return access.token;
    const now = Math.floor(Date.now() / 1000);
    const assertion = signJwt({ alg: 'RS256', typ: 'JWT' }, {
      iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
    }, account.private_key);
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error_description || 'Google sign-in for push failed.');
    access = { token: d.access_token, expires: Date.now() + d.expires_in * 1000 };
    return access.token;
  };
  return {
    platform: 'android',
    async send(deviceToken, { title, body, data }) {
      try {
        const res = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
          method: 'POST', headers: { Authorization: `Bearer ${await auth()}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: {
            token: deviceToken, notification: { title, body },
            data: Object.fromEntries(Object.entries(data || {}).map(([k, v]) => [k, String(v)])),
            android: { priority: 'high', notification: { tag: data?.matchId ? `chat-${data.matchId}` : undefined, channel_id: 'messages' } },
          } }),
        });
        const d = await res.json().catch(() => ({}));
        const code = d.error?.details?.find((x) => x.errorCode)?.errorCode || d.error?.status;
        return { ok: res.ok, gone: res.status === 404 || code === 'UNREGISTERED', status: res.status, reason: code };
      } catch (e) {
        return { ok: false, gone: false, reason: e.message };
      }
    },
  };
}

export function envPush(env = process.env) {
  const senders = [apnsSender(env), fcmSender(env)].filter(Boolean);
  return senders.length ? Object.fromEntries(senders.map((s) => [s.platform, s])) : null;
}

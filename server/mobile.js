// What the iPhone and Android apps need from the server, kept apart from the game itself:
// - CORS for the apps' own origins, since they load the web build from inside the app and call this API from there;
// - a sign-in token sent as a header (the apps cannot rely on a cookie from another origin);
// - deleting all of a person's data, reporting a reply, the AI-sharing choice, and push notification tokens.
import crypto from 'node:crypto';
import { prepared, transact } from './db.js';
import { firstName } from './characters.js';
import { str } from './http.js';

// capacitor://localhost is the iPhone app, https://localhost the Android app. APP_ORIGINS adds more, comma separated.
// In non-production environments http://localhost is also allowed for local dev and CI smoke flows.
const PROD_APP_ORIGINS = ['capacitor://localhost', 'https://localhost'];
const DEV_APP_ORIGINS = ['http://localhost'];
const CUSTOM_SCHEME_ORIGIN = /^(capacitor|ionic):\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*)(?::(\d{1,5}))?$/i;
export const TOKEN_HEADER = 'X-WL-Token';

function normalizeOrigin(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '*') return null;
  const custom = CUSTOM_SCHEME_ORIGIN.exec(s);
  if (custom) {
    const [, scheme, host, port] = custom;
    if (port !== undefined) {
      if (port.startsWith('0')) return null;
      const n = Number(port);
      if (n < 1 || n > 65535) return null;
    }
    return `${scheme.toLowerCase()}://${host.toLowerCase()}${port ? `:${port}` : ''}`;
  }
  const sep = s.indexOf('://');
  if (sep < 1 || /[/?#\\]/.test(s.slice(sep + 3))) return null;
  try {
    const url = new URL(s);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password && url.origin !== 'null') {
      return url.origin;
    }
  } catch {}
  return null;
}

export function parseAppOrigins(extra = process.env.APP_ORIGINS, { nodeEnv = process.env.NODE_ENV } = {}) {
  const defaults = nodeEnv === 'production' ? PROD_APP_ORIGINS : [...PROD_APP_ORIGINS, ...DEV_APP_ORIGINS];
  const allowed = new Set(defaults);
  for (const part of String(extra || '').split(',')) {
    const origin = normalizeOrigin(part);
    if (origin) allowed.add(origin);
  }
  return allowed;
}
export const REPORT_REASONS = ['sexual', 'hateful', 'violent', 'self_harm', 'minor', 'scam', 'other'];
// Rows that limits and one-time codes depend on stay, under an anonymous id, so a deleted user's codes are not handed out again.
const KEEP_COUNTS = new Set(['picture_log', 'offer_grants', 'ai_log', 'offer_codes']);

/** The session token from an `Authorization: Bearer` header, if it is well formed. */
export function bearer(req) {
  const m = /^Bearer ([a-f0-9]{32})$/.exec(req.headers.authorization || '');
  return m?.[1] || null;
}

export function mobileCors(app, extra = process.env.APP_ORIGINS, { nodeEnv = process.env.NODE_ENV } = {}) {
  const allowed = parseAppOrigins(extra, { nodeEnv });
  app.use(['/api', '/privacy', '/terms'], (req, res, next) => {
    const origin = req.headers.origin;
    res.vary('Origin');
    if (origin && allowed.has(origin)) {
      req.appOrigin = true;
      res.set({
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Expose-Headers': TOKEN_HEADER,
        'Access-Control-Max-Age': '7200',
      });
      if (req.method === 'OPTIONS') return res.status(204).end();
    } else if (origin && req.method === 'OPTIONS') {
      return res.status(403).end();
    }
    next();
  });
}

export function migrateMobile(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_tokens (
      token TEXT PRIMARY KEY, user_id TEXT NOT NULL, platform TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS push_tokens_user ON push_tokens (user_id);
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT, message_id INTEGER, character_id TEXT, reason TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, resolved INTEGER NOT NULL DEFAULT 0
    );
  `);
}

/** Deletes everything stored for one person. */
export const deleteUser = (db, userId) => transact(db, () => {
  const q = prepared(db);
  const anon = `deleted-${crypto.randomBytes(8).toString('hex')}`;
  q('DELETE FROM pending_replies WHERE match_id IN (SELECT id FROM matches WHERE user_id = ?)').run(userId);
  q('DELETE FROM messages WHERE match_id IN (SELECT id FROM matches WHERE user_id = ?)').run(userId);
  // Every table with a user_id column, including ones added later.
  const tables = q("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name)
    .filter((t) => t !== 'users' && q(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'user_id'));
  for (const t of tables) {
    if (KEEP_COUNTS.has(t)) q(`UPDATE ${t} SET user_id = ? WHERE user_id = ?`).run(anon, userId);
    else if (t === 'reports') q('UPDATE reports SET user_id = NULL WHERE user_id = ?').run(userId);
    else q(`DELETE FROM ${t} WHERE user_id = ?`).run(userId);
  }
  q('DELETE FROM users WHERE id = ?').run(userId);
});

export function setConsent(db, userId, enabled, provider) {
  const flag = Number(enabled);
  prepared(db)(`UPDATE users SET ai_ok = ?, ai_epoch = ai_epoch + 1, ai_provider = ?
    WHERE id = ? AND (ai_ok != ? OR ai_provider IS NOT ?)`).run(flag, enabled ? provider : null, userId, flag, enabled ? provider : null);
}

export function setupMobile(app, db, { push, hasStream, byId }) {
  const q = prepared(db);
  const recent = new Map(); // userId -> report times, to stop floods

  app.delete('/api/me', (req, res) => {
    if (req.body?.playerId !== req.user.id) return res.status(409).json({ error: 'The active player changed. Reopen Settings.' });
    deleteUser(db, req.user.id);
    res.setHeader('Set-Cookie', 'wl_uid=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
    // Pictures and voice messages are kept by the browser for speed; this clears those copies too.
    res.setHeader('Clear-Site-Data', '"cache"');
    res.json({ ok: true });
  });

  app.post('/api/reports', (req, res) => {
    const reason = str(req.body.reason);
    if (!REPORT_REASONS.includes(reason)) return res.status(400).json({ error: 'Pick a reason.' });
    const hourAgo = Date.now() - 3600000;
    for (const [k, v] of recent) if (!v.some((t) => t > hourAgo)) recent.delete(k);
    const times = (recent.get(req.user.id) || []).filter((t) => t > hourAgo);
    if (times.length >= 20) return res.status(429).json({ error: 'Too many reports this hour. Try again later.' });
    const row = q(`SELECT g.id, g.text, m.character_id FROM messages g JOIN matches m ON m.id = g.match_id
      WHERE g.id = ? AND m.user_id = ? AND g.sender = 'character'`).get(Number(req.body.messageId), req.user.id);
    if (!row) return res.status(404).json({ error: 'No such message.' });
    q('INSERT INTO reports (user_id, message_id, character_id, reason, note, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      req.user.id, row.id, row.character_id, reason, str(req.body.note, 500), row.text, Date.now());
    recent.set(req.user.id, [...times, Date.now()]);
    res.json({ ok: true });
  });

  app.post('/api/push', (req, res) => {
    const token = str(req.body.token);
    const platform = req.body.platform;
    if (!/^[\w:.-]{16,4096}$/.test(token) || !['ios', 'android'].includes(platform)) return res.status(400).json({ error: 'That device token is not valid.' });
    q('INSERT OR REPLACE INTO push_tokens (token, user_id, platform, created_at) VALUES (?, ?, ?, ?)').run(token, req.user.id, platform, Date.now());
    res.json({ ok: true, enabled: !!push?.[platform] });
  });
  app.delete('/api/push', (req, res) => {
    q('DELETE FROM push_tokens WHERE user_id = ? AND token = ?').run(req.user.id, str(req.body?.token));
    res.json({ ok: true });
  });

  // Admin: what people reported.
  app.get('/admin-api/reports', (req, res) => {
    res.json({ reports: q(`SELECT r.id, r.character_id, r.reason, r.note, r.text, r.created_at, r.resolved,
        CASE WHEN r.resolved=0 AND m.kind IN ('image','voice') AND r.user_id IS NOT NULL THEN m.kind END AS evidence
      FROM reports r LEFT JOIN messages m ON m.id=r.message_id ORDER BY r.resolved, r.id DESC LIMIT 500`).all().map((r) => ({ ...r, character: byId[r.character_id]?.name || r.character_id })) });
  });
  // Only expose the specific attachment of an open report to a signed-in moderator.
  // No duplicate copy survives resolution, reset or account deletion.
  app.get('/admin-api/reports/:id/media', (req, res) => {
    const row = q(`SELECT a.mime, a.data FROM reports r
      JOIN messages m ON m.id=r.message_id AND m.sender='character' AND m.kind IN ('image','voice')
      JOIN matches x ON x.id=m.match_id AND x.user_id=r.user_id
      JOIN media a ON a.id=json_extract(m.meta,'$.media') AND a.user_id=x.user_id
      WHERE r.id=? AND r.resolved=0`).get(Number(req.params.id));
    if (!row || !/^(image\/(jpeg|png|webp)|audio\/(mpeg|mp4|webm|ogg|wav))$/.test(row.mime)) return res.sendStatus(404);
    res.set({ 'Content-Type': row.mime, 'Cache-Control': 'private, no-store' }).send(Buffer.from(row.data));
  });
  app.post('/admin-api/reports/:id/resolve', (req, res) => {
    q('UPDATE reports SET resolved = 1 WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // A character's message reaches the phone as a notification when the app is not open.
  // Several messages in a row make one notification per chat a minute.
  const lastSent = new Map();
  function notify(userId, data) {
    if (!push || hasStream(userId) || !data?.messages?.length) return;
    const msg = data.messages.find((m) => m.sender === 'character');
    if (!msg) return;
    const key = `${userId}:${data.matchId}`;
    const now = Date.now();
    for (const [k, at] of lastSent) { if (now - at < 60000) break; lastSent.delete(k); } // oldest first
    if (lastSent.has(key)) return;
    lastSent.set(key, now);
    const c = byId[data.match?.character?.id];
    const name = c ? firstName(c) : 'Someone';
    const body = msg.meta?.support || data.match?.caring ? 'You have a new message.'
      : msg.kind === 'image' ? 'Sent you a picture' : msg.kind === 'voice' ? 'Sent you a voice message'
      : msg.kind === 'postcard' ? 'Sent you a photo' : msg.kind === 'offer' ? 'Sent you a gift' : String(msg.text || '').slice(0, 140);
    const unread = q(`SELECT COUNT(*) AS n FROM messages g JOIN matches m ON m.id = g.match_id
      WHERE m.user_id = ? AND g.sender = 'character' AND g.seen = 0`).get(userId).n;
    for (const t of q('SELECT token, platform FROM push_tokens WHERE user_id = ?').all(userId)) {
      const sender = push[t.platform];
      if (!sender) continue;
      sender.send(t.token, { title: name, body, badge: unread, data: { matchId: data.matchId } }).then((r) => {
        if (r.gone) q('DELETE FROM push_tokens WHERE token = ?').run(t.token);
        else if (!r.ok) console.warn(`Push to ${t.platform} failed: ${r.status || ''} ${r.reason || ''}`);
      }).catch((e) => console.warn(`Push to ${t.platform} failed: ${e.message}`));
    }
  }
  return { notify };
}

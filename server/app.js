import express from 'express';
import compression from 'compression';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { SocketAddress } from 'node:net';
import { declaresMinor } from './support.js';
import { MORE } from './more.js';
import { CHARACTERS, INTERESTS, LEVELS, byId, canPicture, firstName, levelFor, publicCharacter, shortCharacter } from './characters.js';
import { prepared, pruneVisitors, transact } from './db.js';
import { planReply, planCrisis, isCrisis, typingEta, detectIntent } from './engine.js';
import { jsonErrors, safely, str } from './http.js';
import { serveSite } from './site.js';
import { envAi } from './ai.js';
import { setupAdmin, asksOffer } from './admin.js';
import { migrateSessions, sessionFor, issueSession } from './sessions.js';
import { setConsent, mobileCors, migrateMobile, setupMobile, bearer, TOKEN_HEADER } from './mobile.js';
import { envPush } from './push.js';

export const RULES = {
  maxEnergy: 20,
  regenMs: 3 * 60 * 1000,
  startGems: 30,
  dailyGems: 15,
  levelUpGems: 10,
  refillCost: 10,
  unlockCost: 8,
  rekindleCost: 20,
  dateEnergy: 3,
  dateMinLevel: 2,
  dateBonus: 6,
  secondDateLevel: 3,
  secondDateGems: 12,
  keepsakeLevel: 4,
  keepsakeCost: 15,
  // Characters send gift cards and coupon codes from this level up (3 is Close, the level above Friends),
  // and each sends one person at most this many in a calendar month.
  giftMinLevel: 3,
  giftsPerMonth: 1,
  maxImageBytes: 2 * 1024 * 1024,
  // About two minutes of recorded speech.
  maxVoiceBytes: 2 * 1024 * 1024,
  // A minute of fast speech fits.
  maxVoiceChars: 1500,
  // A character sends at most one generated picture per this many of their messages, unless asked for one.
  pictureGap: 6,
  // Generated pictures per rolling day: for one browser, and for everyone together (PICTURES_PER_DAY overrides the total).
  userPicturesPerDay: 10,
  picturesPerDay: 200,
  // Model-written replies and voice transcriptions per rolling day: for one browser, and for everyone together.
  // Past either, replies fall back to the scripted lines, so a script or a busy day cannot run up the bill.
  aiPerUserPerDay: 300,
  aiPerDay: 20000,
  // New anonymous players one network address may start per hour, so clearing cookies cannot farm gems or offers.
  newUsersPerHour: 30,
};

const VOICE_URL = /^data:(audio\/(?:webm|ogg|mp4|mpeg|wav))(?:;[ \t]*codecs=[ \t]*(?:"[\w., -]+"|[\w.,-]+))?;base64,([A-Za-z0-9+/=]+)$/;
const IMAGE_URL = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/;
// Only a request for a picture counts: "show me what you mean" or "I can't picture it" does not start a paid generation.
// Whole words only, so "picked" or "pickles" is not a picture request.
export const ASKS_PICTURE = /\b(?:photos?|pics?|selfies?|snapshots?|show me (?:you|your)|(?:send|take|draw)(?: me)? (?:a |another |one )?(?:pictures?|images?|drawings?))\b/i;

// Only this site's own files run or load here. Pictures and voice messages may also come from memory (data: and blob:).
const CSP = ["default-src 'self'", "img-src 'self' data: blob:", "media-src 'self' data: blob:", "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
const MAX_STREAMS = 6;
// Relies on Express's trust proxy setting so untrusted direct clients cannot spoof X-Forwarded-Proto.
const isHttps = (req) => Boolean(req.secure);

export function parseTrustProxy(raw) {
  if (raw === undefined || raw === null || raw === false) return false;
  if (raw === true) throw new Error('TRUST_PROXY must be an explicit hop count or proxy subnet/IP list, not true.');
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw < 0) {
      throw new Error('TRUST_PROXY hop count must be a non-negative safe integer.');
    }
    return raw === 0 ? false : raw;
  }
  const value = String(raw).trim();
  const lower = value.toLowerCase();
  if (!value || lower === 'false' || lower === 'off' || value === '0') return false;
  if (lower === 'true' || value === '*') {
    throw new Error('TRUST_PROXY must be an explicit hop count or proxy subnet/IP list, not a wildcard.');
  }
  if (/^-\d+$/.test(value)) {
    throw new Error('TRUST_PROXY hop count must be a non-negative safe integer.');
  }
  if (/^\d+$/.test(value)) {
    const n = Number(value);
    if (!Number.isSafeInteger(n)) {
      throw new Error('TRUST_PROXY hop count must be a non-negative safe integer.');
    }
    return n === 0 ? false : n;
  }
  return value;
}
/** One home or office: a whole IPv6 network counts as one address, since a single device can use many of them. */
function network(ip) {
  if (!ip.includes(':')) return ip;
  try {
    const addr = new SocketAddress({ address: ip, family: 'ipv6' }).address;
    if (addr.startsWith('::ffff:') && addr.includes('.')) return addr.slice(7);
    const [left, right] = addr.split('::');
    const front = left ? left.split(':') : [];
    const back = right ? right.split(':') : [];
    return [...front, ...Array(8 - front.length - back.length).fill('0'), ...back].slice(0, 4).join(':');
  } catch { return ''; }
}
const hash = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; };

export function createApp(db, { pace = 1, staticDir, ai: baseAi = envAi(), adminPassword = process.env.ADMIN_PASSWORD, push = envPush(), appOrigins, trustProxy = process.env.TRUST_PROXY, nodeEnv = process.env.NODE_ENV } = {}) {
  const app = express();
  migrateMobile(db);
  migrateSessions(db);
  // The store apps call the API from their own origin.
  mobileCors(app, appOrigins, { nodeEnv });
  app.disable('x-powered-by');
  // Behind a proxy set TRUST_PROXY for the verified chain so req.ip and req.secure are the visitor's.
  const proxySetting = parseTrustProxy(trustProxy);
  app.set('trust proxy', proxySetting);
  let warned = Boolean(proxySetting);
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self)',
      'Content-Security-Policy': CSP,
    });
    if (isHttps(req)) res.set('Strict-Transport-Security', 'max-age=15552000');
    if (!warned && req.headers['x-forwarded-for']) {
      warned = true;
      console.warn('A proxy is in front of this server but TRUST_PROXY is not set, so every visitor looks like one address and the new-player limit applies to all of them together. Verify the forwarding chain before setting TRUST_PROXY.');
    }
    next();
  });
  // For the host's health check. It touches the database but, unlike /api, makes no player.
  app.get('/healthz', (req, res) => { q('SELECT 1').get(); res.set('X-Wavelength-Service', 'api-v1').json({ ok: true }); });
  // Everything with text in it goes out compressed, except the live event stream, which must not wait for a full buffer.
  app.use(compression({ threshold: 1024, filter: (req, res) => !/event-stream/.test(String(res.getHeader('Content-Type'))) && compression.filter(req, res) }));
  app.use('/admin-api', (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
  // The admin can switch the model off; replies are then scripted.
  let ai = baseAi;
  const provider = baseAi ? (baseAi.provider || 'OpenAI') : null;
  const termsVersion = '2026-12-28';
  // Only sending a message carries a picture, so only that route takes a large body.
  app.use('/api/chat/:id/send', express.json({ limit: '3mb' }));
  // An offer can carry a pool of up to 5,000 pasted codes, which does not fit the usual limit.
  app.use('/admin-api/offers', express.json({ limit: '400kb' }));
  app.use(express.json({ limit: '20kb' }));
  app.use((req, res, next) => { req.body ??= {}; next(); });

  const streams = new Map(); // userId -> Set<res>
  let notifyPush = () => {};
  const emit = (userId, event, data) => {
    const live = streams.get(userId);
    if (live) {
      const text = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      for (const res of live) res.write(text);
    }
    // Nobody has the app open: a new message goes to their phone instead.
    if (event === 'new_message') notifyPush(userId, data);
  };

  const q = prepared(db);
  const now = () => Date.now();
  // A different destination requires a new consent decision, including after a restart.
  if (provider) q('UPDATE users SET ai_ok=0, ai_epoch=ai_epoch+1, ai_provider=NULL WHERE ai_ok=1 AND ai_provider IS NOT ?').run(provider);

  const { pickOffer, grantOffer, markCopied, giftNetwork } = setupAdmin(app, db, {
    RULES, password: adminPassword, hasAi: !!baseAi, getAi: () => ai, setAi: (on) => {
      if (!on && ai) db.exec('UPDATE users SET ai_epoch = ai_epoch+1 WHERE ai_ok=1');
      ai = on ? baseAi : null;
      for (const id of streams.keys()) emit(id, 'settings', {});
    },
  });

  const fromNetwork = (req) => giftNetwork(network(req.ip || req.socket.remoteAddress || ''));
  // --- users -----------------------------------------------------------
  function regen(user) {
    if (user.energy >= RULES.maxEnergy) return { ...user, energy_at: now() };
    const gained = Math.floor((now() - user.energy_at) / RULES.regenMs);
    if (gained <= 0) return user;
    const energy = Math.min(RULES.maxEnergy, user.energy + gained);
    const energy_at = energy >= RULES.maxEnergy ? now() : user.energy_at + gained * RULES.regenMs;
    q('UPDATE users SET energy = ?, energy_at = ? WHERE id = ?').run(energy, energy_at, user.id);
    return { ...user, energy, energy_at };
  }

  function wallet(user) {
    const today = new Date().toISOString().slice(0, 10);
    return {
      energy: user.energy,
      maxEnergy: RULES.maxEnergy,
      nextEnergyAt: user.energy >= RULES.maxEnergy ? null : user.energy_at + RULES.regenMs,
      gems: user.gems,
      canClaim: user.last_claim !== today,
      // Daily gems reset at midnight UTC.
      nextClaimAt: Date.parse(`${today}T00:00:00Z`) + 86400000,
      // The times above are by this clock. A phone set a few minutes off would otherwise count down wrongly.
      now: now(),
    };
  }

  const getUser = (id) => {
    const u = q('SELECT * FROM users WHERE id = ?').get(id);
    return u ? regen(u) : null;
  };

  // People who looked in and never started are cleared out after 30 days.
  const tidy = () => {
    try {
      pruneVisitors(db);
      q('DELETE FROM gift_networks WHERE at<=?').run(now() - 86400000);
    } catch (e) { console.error('Clearing old visitors failed:', e.message); }
  };
  tidy();
  const tidying = setInterval(tidy, 86400000);
  tidying.unref();

  const newUsers = new Map(); // network address -> times it started a new player in the last hour
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const cookie = /(?:^|;\s*)wl_uid=([a-f0-9]{32})(?:;|$)/.exec(req.headers.cookie || '');
    const token = bearer(req) || cookie?.[1];
    const startup = req.method === 'GET' && req.path === '/me';
    const session = sessionFor(db, token, startup);
    let replacement = session?.replacement;
    let user = session && getUser(session.id);
    if (!user) {
      const supplied = req.headers.authorization || /(?:^|;\s*)wl_uid=/.test(req.headers.cookie || '');
      const fresh = req.method === 'POST' && req.path === '/session/new' && req.body.confirm === true;
      if (!fresh && (!startup || supplied)) return res.status(401).json({ error: 'Session unavailable. Reload to reconnect.' });
      const hourAgo = now() - 3600000;
      for (const [k, v] of newUsers) if (!v.some((t) => t > hourAgo)) newUsers.delete(k);
      const from = network(req.ip || req.socket.remoteAddress || '');
      const recent = (newUsers.get(from) || []).filter((t) => t > hourAgo);
      if (recent.length >= RULES.newUsersPerHour) return res.status(429).json({ error: 'Too many new visitors from this network. Try again later.' });
      newUsers.set(from, [...recent, now()]);
      const id = crypto.randomUUID();
      replacement = transact(db, () => {
        q('INSERT INTO users (id, energy, energy_at, gems, created_at, ai_ok) VALUES (?, ?, ?, ?, ?, 0)').run(
          id, RULES.maxEnergy, now(), RULES.startGems, now());
        return issueSession(db, id);
      });
      user = getUser(id);
    }
    if (replacement) {
      if (req.appOrigin || bearer(req)) res.setHeader(TOKEN_HEADER, replacement);
      res.setHeader('Set-Cookie', `wl_uid=${replacement}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${isHttps(req) ? '; Secure' : ''}`);
    }
    req.user = user;
    next();
  });

  const accepted = (u) => !u.age_hold && !!u.name && !!u.adult_confirmed_at && u.terms_version === termsVersion;
  const me = (user) => ({
    playerId: user.id,
    name: user.name,
    provider, termsVersion, aiEpoch: user.ai_epoch,
    aiAvailable: !!ai, voiceAvailable: !!ai?.transcribe,
    aiOk: !!user.ai_ok && user.ai_provider === provider,
    interests: JSON.parse(user.interests),
    onboarded: accepted(user), ageHold: !!user.age_hold,
    wallet: wallet(user),
  });

  app.get(['/api/me', '/api/profile'], (req, res) => {
    res.json({ me: me(req.user), interests: INTERESTS, levels: LEVELS, rules: RULES, characters: CHARACTERS.filter((c) => !c.hidden).length });
  });

  app.post('/api/session/new', (req, res) => res.json({ ok: true }));

  const canEnable = (body) => ai && body.provider === provider;
  const stale = (res) => res.status(409).json({ error: 'Settings have changed. Refresh and confirm again.' });
  const ageRequired = (res) => res.status(403).json({ ageHold: true, error: 'This game is for adults only. Play is paused pending age confirmation.' });
  app.post('/api/onboarding', (req, res) => {
    if (req.user.age_hold) return ageRequired(res);
    const name = str(req.body.name, 30);
    if (!name) return res.status(400).json({ error: 'Tell us what to call you.' });
    if (req.body.adult !== true || req.body.termsVersion !== termsVersion) {
      return res.status(400).json({ error: 'Confirm your age and accept the current terms.' });
    }
    if ((accepted(req.user) || req.body.aiOk === true) && req.body.aiEpoch !== req.user.ai_epoch) return stale(res);
    if (req.body.aiOk === true && !canEnable(req.body)) return stale(res);
    const interests = (Array.isArray(req.body.interests) ? req.body.interests : []).filter((i) => INTERESTS.includes(i));
    transact(db, () => {
      q('UPDATE users SET name = ?, interests = ?, terms_version = ?, adult_confirmed_at = ? WHERE id = ?')
        .run(name, JSON.stringify(interests), termsVersion, now(), req.user.id);
      setConsent(db, req.user.id, req.body.aiOk === true, provider);
    });
    const updated = me(getUser(req.user.id));
    emit(req.user.id, 'settings', { aiEpoch: updated.aiEpoch });
    res.json({ me: updated });
  });

  app.use('/api', (req, res, next) => {
    if (accepted(req.user) || (req.method === 'DELETE' && req.path === '/me')) return next();
    if (req.user.age_hold) return ageRequired(res);
    return res.status(403).json({ error: 'Complete onboarding first.' });
  });

  app.post('/api/settings', (req, res) => {
    if (typeof req.body.aiOk !== 'boolean') return res.status(400).json({ error: 'Choose on or off.' });
    if (req.body.aiEpoch !== req.user.ai_epoch || (req.body.aiOk && !canEnable(req.body))) return stale(res);
    setConsent(db, req.user.id, req.body.aiOk, provider);
    const updated = me(getUser(req.user.id));
    emit(req.user.id, 'settings', { aiEpoch: updated.aiEpoch });
    res.json({ me: updated, aiOk: updated.aiOk });
  });

  app.get('/api/gifts', (req, res) => {
    const rows = q(`SELECT g.offer_id, g.code, g.details, g.at, o.title, o.kind FROM offer_grants g
      LEFT JOIN offers o ON g.offer_id=o.id WHERE g.user_id=? AND g.code IS NOT NULL ORDER BY g.at DESC`).all(req.user.id);
    res.json({ gifts: rows.map((g) => ({ offerId: g.offer_id, title: g.title || 'Saved code', kind: g.kind,
      ...JSON.parse(g.details || '{}'), code: g.code, at: g.at })) });
  });

  app.post('/api/reset', (req, res) => {
    transact(db, () => {
      for (const { id } of q('SELECT id FROM matches WHERE user_id = ?').all(req.user.id)) {
        q('DELETE FROM messages WHERE match_id = ?').run(id);
        q('DELETE FROM pending_replies WHERE match_id = ?').run(id);
      }
      q('DELETE FROM media WHERE user_id = ?').run(req.user.id);
      q('DELETE FROM matches WHERE user_id = ?').run(req.user.id);
      q('DELETE FROM swipes WHERE user_id = ?').run(req.user.id);
    });
    // The name, interests and wallet stay, so starting over cannot be used to farm gems.
    res.json({ ok: true });
  });

  // --- wallet ----------------------------------------------------------
  const spendGems = (user, n) => {
    if (user.gems < n) return false;
    q('UPDATE users SET gems = gems - ? WHERE id = ?').run(n, user.id);
    return true;
  };
  const pushWallet = (userId) => emit(userId, 'wallet', wallet(getUser(userId)));

  app.post('/api/gems/claim', (req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    if (req.user.last_claim === today) return res.status(409).json({ error: 'Already claimed today.' });
    q('UPDATE users SET gems = gems + ?, last_claim = ? WHERE id = ?').run(RULES.dailyGems, today, req.user.id);
    res.json({ wallet: wallet(getUser(req.user.id)) });
  });

  app.post('/api/energy/refill', (req, res) => {
    if (req.body.cost !== RULES.refillCost) return stale(res);
    if (req.user.energy >= RULES.maxEnergy) return res.status(409).json({ error: 'Energy is already full.' });
    const paid = q(`UPDATE users SET gems = gems - ?, energy = ?, energy_at = ?
      WHERE id = ? AND gems >= ? AND energy < ?`).run(RULES.refillCost, RULES.maxEnergy, now(), req.user.id, RULES.refillCost, RULES.maxEnergy);
    if (!paid.changes) return res.status(402).json({ error: 'Not enough gems.' });
    res.json({ wallet: wallet(getUser(req.user.id)) });
  });

  // --- deck ------------------------------------------------------------
  // Best matches first: shared interests, then characters with portraits, then an order of this person's own,
  // so everyone does not meet the same names in the same alphabetical row. `limit` sends only the top of the deck.
  app.get('/api/deck', (req, res) => {
    const swiped = new Set(q('SELECT character_id FROM swipes WHERE user_id = ?').all(req.user.id).map((s) => s.character_id));
    const mine = new Set(JSON.parse(req.user.interests));
    const left = CHARACTERS.filter((c) => !c.hidden && !swiped.has(c.id))
      .map((c) => ({ c, shared: c.interests.filter((i) => mine.has(i)), photo: canPicture(c.id) ? 1 : 0, own: hash(req.user.id + c.id) }))
      .sort((a, b) => b.shared.length - a.shared.length || b.photo - a.photo || a.own - b.own);
    const limit = Number.parseInt(req.query.limit, 10);
    const passed = q('SELECT COUNT(*) AS n FROM swipes WHERE user_id = ? AND liked = 0').get(req.user.id).n;
    res.json({
      deck: (limit > 0 ? left.slice(0, limit) : left).map(({ c, shared }) => ({ ...publicCharacter(c), shared })),
      total: left.length,
      passed,
    });
  });

  app.post('/api/swipe/undo', (req, res) => {
    const r = q('DELETE FROM swipes WHERE user_id = ? AND character_id = ? AND liked = 0').run(req.user.id, str(req.body.characterId));
    if (!r.changes) return res.status(409).json({ error: 'Nothing to undo.' });
    res.json({ ok: true });
  });

  app.post('/api/deck/reshuffle', (req, res) => {
    q('DELETE FROM swipes WHERE user_id = ? AND liked = 0').run(req.user.id);
    res.json({ ok: true });
  });

  app.post('/api/swipe', (req, res) => {
    const c = byId[str(req.body.characterId)];
    if (!c) return res.status(404).json({ error: 'Unknown character.' });
    const liked = req.body.like ? 1 : 0;
    q('INSERT OR REPLACE INTO swipes (user_id, character_id, liked) VALUES (?, ?, ?)').run(req.user.id, c.id, liked);
    if (!liked) return res.json({ match: null });
    q('INSERT OR IGNORE INTO matches (user_id, character_id, created_at) VALUES (?, ?, ?)').run(req.user.id, c.id, now());
    const match = q('SELECT * FROM matches WHERE user_id = ? AND character_id = ?').get(req.user.id, c.id);
    const count = q('SELECT COUNT(*) AS n FROM messages WHERE match_id = ?').get(match.id).n;
    // Liking twice in a row (a double tap, or a retry on a slow connection) must not send the opener twice.
    if (!count && !replying.has(match.id)) deliver(match.id, [{ kind: 'text', text: c.opener }], 0, { lead: 1500 });
    res.json({ match: matchView(match) });
  });

  // --- matches & chat --------------------------------------------------
  const msgView = (m) => {
    let meta = JSON.parse(m.meta);
    // A locked postcard reveals neither its caption nor which picture it is.
    if (m.kind === 'postcard' && meta.locked) meta = { locked: true, cost: meta.cost ?? RULES.unlockCost };
    return {
      id: m.id, matchId: m.match_id, sender: m.sender, kind: m.kind, meta, at: m.created_at, seen: !!m.seen,
      text: m.kind === 'postcard' && meta.locked ? '' : m.text,
    };
  };

  function matchView(m) {
    const state = JSON.parse(m.state);
    const last = q('SELECT * FROM messages WHERE match_id = ? ORDER BY id DESC LIMIT 1').get(m.id);
    const unread = q("SELECT COUNT(*) AS n FROM messages WHERE match_id = ? AND sender != 'user' AND seen = 0").get(m.id).n;
    const c = byId[m.character_id];
    const d = state.date;
    return {
      id: m.id,
      character: publicCharacter(c),
      score: m.score,
      level: levelFor(m.score),
      ended: !!m.ended,
      replying: replying.has(m.id),
      unread, caring: state.care > 0,
      last: last ? msgView(last) : null,
      dates: datesOf(c).map((dt, idx) => ({
        idx,
        title: dt.title,
        minLevel: dt.minLevel,
        gems: dt.gems,
        unlocked: levelFor(m.score).level >= dt.minLevel,
        completed: doneCount(state, idx),
        active: !!d && (d.idx || 0) === idx,
      })),
    };
  }

  const ownMatch = (req, res) => {
    const m = q('SELECT * FROM matches WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!m) res.status(404).json({ error: 'No such chat.' });
    return m;
  };

  // One query for the whole list, and only what the list shows. The rest of a match comes when its chat is opened.
  app.get('/api/matches', (req, res) => {
    const rows = q(`SELECT m.*, g.id AS gid, g.sender, g.kind, g.text, g.meta, g.seen, g.created_at AS at,
        (SELECT COUNT(*) FROM messages u WHERE u.match_id = m.id AND u.seen = 0 AND u.sender != 'user') AS unread
      FROM matches m LEFT JOIN messages g ON g.id = (SELECT MAX(id) FROM messages WHERE match_id = m.id)
      WHERE m.user_id = ? ORDER BY g.created_at DESC, g.id DESC`).all(req.user.id);
    res.json({
      matches: rows.map((m) => {
        const last = m.gid && msgView({ id: m.gid, match_id: m.id, sender: m.sender, kind: m.kind, text: m.text.slice(0, 160), meta: m.meta, seen: m.seen, created_at: m.at });
        return {
          id: m.id, character: shortCharacter(byId[m.character_id]), score: m.score, level: levelFor(m.score),
          ended: !!m.ended, replying: replying.has(m.id), unread: m.unread, last: last || null,
        };
      }),
    });
  });

  app.get('/api/chat/:id/messages', (req, res) => {
    const m = ownMatch(req, res);
    if (!m) return;
    // `limit` sends the newest ones only, and `before` the ones just older than a message already on screen.
    const limit = Math.min(200, Number.parseInt(req.query.limit, 10) || 0);
    const before = Number.parseInt(req.query.before, 10) || Number.MAX_SAFE_INTEGER;
    const rows = limit > 0
      ? q('SELECT * FROM messages WHERE match_id = ? AND id < ? ORDER BY id DESC LIMIT ?').all(m.id, before, limit + 1).reverse()
      : q('SELECT * FROM messages WHERE match_id = ? ORDER BY id').all(m.id);
    const more = limit > 0 && rows.length > limit;
    res.json({ messages: (more ? rows.slice(1) : rows).map(msgView), more, match: matchView(m), typing: replying.has(m.id) });
  });

  app.post('/api/chat/:id/read', (req, res) => {
    const m = ownMatch(req, res);
    if (!m) return;
    q("UPDATE messages SET seen = 1 WHERE match_id = ? AND seen = 0 AND sender != 'user'").run(m.id);
    res.json({ ok: true });
  });

  function saveMedia(userId, mime, data) {
    const id = crypto.randomBytes(16).toString('hex');
    q('INSERT INTO media (id, user_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)').run(id, userId, mime, data, now());
    return id;
  }

  // Generated pictures are paid for by whoever runs the app, so they are capped whatever a player asks for.
  const capEnv = Number.parseInt(process.env.PICTURES_PER_DAY ?? '', 10);
  // 0 switches generated pictures off.
  // The environment sets a ceiling; the admin setting can only lower it.
  const pictureCap = () => (capEnv >= 0 ? Math.min(capEnv, RULES.picturesPerDay) : RULES.picturesPerDay);
  function takePicture(userId) {
    const since = now() - 86400000;
    q('DELETE FROM picture_log WHERE at < ?').run(since);
    if (q('SELECT COUNT(*) AS n FROM picture_log').get().n >= pictureCap()) return false;
    if (q('SELECT COUNT(*) AS n FROM picture_log WHERE user_id = ?').get(userId).n >= RULES.userPicturesPerDay) return false;
    return q('INSERT INTO picture_log (user_id, at) VALUES (?, ?)').run(userId, now()).lastInsertRowid;
  }

  // Every model call is paid for, so each one takes a slot from a per-player and an overall daily budget.
  function takeAi(userId) {
    const since = now() - 86400000;
    q('DELETE FROM ai_log WHERE at < ?').run(since);
    if (q('SELECT COUNT(*) AS n FROM ai_log').get().n >= RULES.aiPerDay) return false;
    if (q('SELECT COUNT(*) AS n FROM ai_log WHERE user_id = ?').get(userId).n >= RULES.aiPerUserPerDay) return false;
    q('INSERT INTO ai_log (user_id, at) VALUES (?, ?)').run(userId, now());
    return true;
  }

  app.post('/api/messages/:id/copied', (req, res) => {
    const row = q(`SELECT messages.* FROM messages JOIN matches ON matches.id = messages.match_id
                   WHERE messages.id = ? AND matches.user_id = ? AND messages.kind = 'offer'`).get(Number(req.params.id), req.user.id);
    if (!row) return res.status(404).json({ error: 'No such offer.' });
    markCopied(JSON.parse(row.meta).offerId, req.user.id);
    res.json({ ok: true });
  });

  app.get('/api/media/:id', (req, res) => {
    const row = q('SELECT mime, data FROM media WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    if (!row) return res.status(404).json({ error: 'No such picture.' });
    const data = Buffer.from(row.data.buffer, row.data.byteOffset, row.data.byteLength);
    // A stored picture never changes, so the browser keeps its own copy for a month instead of fetching it on every visit.
    res.set({ 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=2592000, immutable', 'Accept-Ranges': 'bytes' });
    // Safari only plays audio it can fetch in byte ranges.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (!range || (!range[1] && !range[2])) return res.send(data);
    const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
    if (start > end) return res.status(416).set('Content-Range', `bytes */${data.length}`).end();
    res.status(206).set('Content-Range', `bytes ${start}-${end}/${data.length}`).send(data.subarray(start, end + 1));
  });

  function insertMessage(matchId, sender, kind, text, meta = {}, epoch = null) {
    const r = q('INSERT INTO messages (match_id, sender, kind, text, meta, created_at, ai_epoch) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      matchId, sender, kind, text, JSON.stringify(meta), now(), epoch);
    return q('SELECT * FROM messages WHERE id = ?').get(Number(r.lastInsertRowid));
  }

  /** Applies a relationship change; returns system messages (level up / ended) to show. */
  function applyDelta(matchId, delta) {
    const m = q('SELECT * FROM matches WHERE id = ?').get(matchId);
    const before = levelFor(m.score);
    const score = Math.max(0, Math.min(100, m.score + delta));
    const after = levelFor(score);
    const first = firstName(byId[m.character_id]);
    const notes = [];
    let ended = m.ended;
    if (after.level > before.level) {
      // Kept per user, not per match, so starting over does not pay the same level twice.
      const paid = q('SELECT level FROM rewards WHERE user_id = ? AND character_id = ?').get(m.user_id, m.character_id);
      const rewarded = Math.max(paid?.level || 0, JSON.parse(m.state).rewarded || 0);
      if (after.level > rewarded) {
        q('INSERT OR REPLACE INTO rewards (user_id, character_id, level) VALUES (?, ?, ?)').run(m.user_id, m.character_id, after.level);
        q('UPDATE users SET gems = gems + ? WHERE id = ?').run(RULES.levelUpGems, m.user_id);
        notes.push(`You and ${first} are now ${after.name}. +${RULES.levelUpGems} gems.`);
      } else notes.push(`You and ${first} are ${after.name} again.`);
    } else if (after.level < before.level) {
      notes.push(`Things cooled off. You and ${first} are back to ${after.name}.`);
    }
    if (score === 0 && !ended) {
      ended = 1;
      notes.push(`${first} has stopped replying. You can reach out again for ${RULES.rekindleCost} gems.`);
    }
    q('UPDATE matches SET score = ?, ended = ? WHERE id = ?').run(score, ended, matchId);
    return notes;
  }

  // Matches with a reply still being delivered; no new message is accepted until it finishes.
  const replying = new Set();
  const timers = new Set();
  let closing = false;
  // A failure in a delayed step is logged. Left alone it would stop the server for everyone.
  const later = (fn, ms) => {
    const t = setTimeout(() => {
      timers.delete(t);
      try { fn(); } catch (e) { console.error('Delayed step failed:', e); }
    }, ms);
    timers.add(t);
    return t;
  };
  const matchRow = (id) => q('SELECT * FROM matches WHERE id = ?').get(id);

  // What is still to be said is kept in the database until it is, so a restart or a deploy loses no reply.
  const keepPending = (matchId, messages, delta, epoch, paid = null) => q(`INSERT INTO pending_replies
    (match_id, messages, delta, at, ai_epoch, paid) VALUES (?, ?, ?, ?, ?, COALESCE(?, 0))
    ON CONFLICT(match_id) DO UPDATE SET messages=excluded.messages, delta=excluded.delta, at=excluded.at,
    ai_epoch=excluded.ai_epoch, paid=COALESCE(?, pending_replies.paid)`)
    .run(matchId, JSON.stringify(messages), delta, now(), epoch, paid, paid);
  const dropPending = (matchId) => q('DELETE FROM pending_replies WHERE match_id = ?').run(matchId);

  const markSeen = (matchId, userId) => {
    if (q("UPDATE messages SET seen = 1 WHERE match_id = ? AND seen = 0 AND sender = 'user'").run(matchId).changes) emit(userId, 'read', { matchId });
  };
  const showTyping = (matchId, userId, etaMs) => emit(userId, 'typing', { matchId, etaMs });

  const consentCurrent = (userId, epoch) => epoch != null && !!ai &&
    !!q('SELECT 1 FROM users WHERE id = ? AND ai_ok = 1 AND ai_epoch = ?').get(userId, epoch);

  const produce = async (msg, characterId, allowed) => (msg.make === 'speak'
    ? ai?.speak(characterId, msg.text, allowed) : ai?.picture(characterId, msg.prompt, allowed));

  // Queue the first-date event durably, even if a different reply is in progress.
  function nextDate(id) {
    if (closing || replying.has(id)) return;
    const row = q('SELECT * FROM date_followups WHERE match_id=? ORDER BY id LIMIT 1').get(id);
    if (!row) return;
    const m = matchRow(id);
    if (!m || m.ended) {
      q('DELETE FROM date_followups WHERE match_id=?').run(id);
      return;
    }
    if (JSON.parse(m.state).care > 0) return;
    const messages = JSON.parse(row.messages);
    transact(db, () => {
      keepPending(id, messages, 0, null, 0);
      q('DELETE FROM date_followups WHERE id=?').run(row.id);
    });
    deliver(id, messages, 0, { lead: 2500 });
  }

  const failures = new Map();
  function recover(id, error) {
    if (closing) return;
    console.error('Reply delivery interrupted:', error.message);
    replying.add(id);
    const attempt = (failures.get(id) || 0) + 1;
    failures.set(id, attempt);
    later(() => {
      try {
        const pending = q('SELECT * FROM pending_replies WHERE match_id=?').get(id);
        const m = matchRow(id);
        if (pending && m && attempt <= 3) {
          return deliver(id, JSON.parse(pending.messages), pending.delta, { lead: 0, epoch: pending.ai_epoch });
        }
        if (pending && m) {
          const note = transact(db, () => {
            if (pending.paid) q('UPDATE users SET energy = MIN(?, energy + 1) WHERE id=?').run(RULES.maxEnergy, m.user_id);
            dropPending(id);
            return insertMessage(id, 'system', 'system', pending.paid
              ? 'The reply could not be delivered. Your energy has been returned.' : 'A reply could not be delivered.');
          });
          emit(m.user_id, 'new_message', { matchId: id, messages: [msgView(note)], match: { ...matchView(m), replying: false }, delta: 0 });
          if (pending.paid) pushWallet(m.user_id);
        }
        failures.delete(id);
        replying.delete(id);
        nextDate(id);
      } catch (e) { recover(id, e); }
    }, Math.min(30000, 200 * 2 ** Math.min(attempt - 1, 8)));
  }

  /**
   * Sends the character's messages one at a time with a typing indicator before each.
   * `lead` is the pause before they read what was sent. `spent` is how long the reply already took to write,
   * which counts towards the pauses, so a slow model does not make anyone wait twice.
   */
  function deliver(matchId, messages, delta, { lead = 700, spent = 0, epoch = null, urgent = false, origin = null } = {}) {
    const match = matchRow(matchId);
    const stop = () => {
      dropPending(matchId);
      failures.delete(matchId);
      replying.delete(matchId);
      nextDate(matchId);
    };
    if (!match || !messages.length) return stop();
    const { user_id: userId, character_id: characterId } = match;
    const held = () => q('SELECT age_hold FROM users WHERE id=?').get(userId)?.age_hold;
    if (held()) return stop();
    replying.add(matchId);
    keepPending(matchId, messages, delta, epoch);
    let i = 0;
    let credit = spent;
    const pause = (ms, atLeast = 0) => {
      if (urgent) return 0;
      const full = ms * pace;
      const wait = Math.max(Math.min(full, atLeast * pace), full - credit);
      credit = Math.max(0, credit - (full - wait));
      return wait;
    };
    const guard = (fn) => (...args) => {
      if (closing) return;
      try { return held() ? stop() : fn(...args); } catch (e) { recover(matchId, e); }
    };
    /** Nothing else is coming, so the browser stops showing them as typing. */
    const quiet = () => {
      emit(userId, 'new_message', { matchId, messages: [], match: { ...matchView(matchRow(matchId)), replying: false }, delta: 0 });
      stop();
    };
    const skip = () => {
      i += 1;
      if (i < messages.length) return later(step, 300 * pace);
      return quiet();
    };
    const step = guard(() => {
      if (!matchRow(matchId)) return stop();
      const msg = messages[i];
      if (msg.kind === 'skip') return skip();
      const eta = pause(msg.make === 'picture' ? 20000 : typingEta(msg.text), 400);
      showTyping(matchId, userId, eta);
      // A picture or recording takes as long as the model does.
      if (msg.make) {
        const allowed = () => !closing && consentCurrent(userId, epoch) && !!matchRow(matchId);
        if (!allowed()) return land(null);
        // Persist a safe fallback *before* crossing the provider boundary.
        // An interruption can lose the media but never repeats the paid request.
        const fallback = msg.make === 'speak' ? { kind: 'text', text: msg.text } : { kind: 'skip', text: '' };
        keepPending(matchId, [fallback, ...messages.slice(i + 1)], i === 0 ? delta : 0, epoch);
        return produce(msg, characterId, allowed).catch(() => null).then(land);
      }
      return later(land, eta);
    });
    const land = guard((made) => {
      const m = matchRow(matchId);
      if (!m) return stop();
      const msg = messages[i];
      if (made && !consentCurrent(userId, epoch)) made = null;
      // A picture that could not be made is left out. A voice reply that could not be spoken arrives as text.
      if (msg.make === 'picture' && !made) return skip();
      let sent = null;
      transact(db, () => {
        if (msg.kind === 'offer') {
          // An offer that ran out while the character was typing is not sent.
          const grant = grantOffer(msg.meta, userId, matchId, m.character_id, levelFor(m.score).level);
          if (!grant) return;
          msg.meta = grant;
        }
        const row = insertMessage(matchId, 'character', msg.make === 'speak' && !made ? 'text' : msg.kind, msg.text,
          made ? { media: saveMedia(userId, made.mime, made.data) } : msg.meta || {}, epoch);
        const notes = i === 0 && delta ? applyDelta(matchId, delta) : [];
        const fresh = matchRow(matchId);
        // A new level can come with a gift card or code from the admin's offers.
        if (notes.some((n) => n.includes(' are now ')) && !fresh.ended && !messages.some((x) => x.kind === 'offer')) {
          const offer = pickOffer(userId, fresh.character_id, levelFor(fresh.score).level, 'level_up', origin);
          if (offer) messages.push(offer);
        }
        if (fresh.ended && messages.slice(i + 1).some((x) => x.kind === 'postcard')) {
          // The chat ended before the postcard went out, so it can be sent again later.
          q('UPDATE matches SET state = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(fresh.state), postcardSent: false }), matchId);
        }
        if (i + 1 < messages.length && !fresh.ended) keepPending(matchId, messages.slice(i + 1), 0, epoch, 0); else dropPending(matchId);
        sent = { rows: [row, ...notes.map((n) => insertMessage(matchId, 'system', 'system', n))], notes, ended: !!fresh.ended };
      });
      if (!sent) return skip();
      const last = i + 1 >= messages.length || sent.ended;
      emit(userId, 'new_message', {
        matchId, messages: sent.rows.map(msgView), match: { ...matchView(matchRow(matchId)), replying: !last }, delta: i === 0 ? delta : 0,
      });
      if (sent.notes.length) pushWallet(userId);
      i += 1;
      if (last) return stop();
      return later(step, 600 * pace);
    });
    later(guard(() => {
      if (!matchRow(matchId)) return stop();
      markSeen(matchId, userId);
      return step();
    }), pause(lead));
  }

  const spendEnergy = (user) => q('UPDATE users SET energy = energy - 1, energy_at = ? WHERE id = ?').run(
    user.energy >= RULES.maxEnergy ? now() : user.energy_at, user.id);

  app.post('/api/chat/:id/send', safely(async (req, res) => {
    const { choiceId: chosen, image: sentImage, voice: sentVoice, requestId } = req.body;
    const before = ownMatch(req, res);
    if (!before) return;
    const pauseForAge = () => {
      const id = req.user.id;
      transact(db, () => {
        q('UPDATE users SET age_hold=1, adult_confirmed_at=NULL, ai_ok=0, ai_provider=NULL, ai_epoch=ai_epoch+1 WHERE id=?').run(id);
        q('DELETE FROM pending_replies WHERE match_id IN (SELECT id FROM matches WHERE user_id=?)').run(id);
        q('DELETE FROM date_followups WHERE match_id IN (SELECT id FROM matches WHERE user_id=?)').run(id);
        q('DELETE FROM push_tokens WHERE user_id=?').run(id);
      });
      emit(id, 'settings', { ageHold: true });
      return ageRequired(res);
    };
    if (chosen == null && declaresMinor(str(req.body.text, 500))) return pauseForAge();
    // Older clients omit the key. Updated clients keep it across retries, including
    // a lost response, and generate a different one for a deliberate second send.
    if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(requestId))) {
      return res.status(400).json({ error: 'Invalid message identifier.' });
    }
    const unheard = () => res.status(422).json({ error: 'Could not make out any words in that recording.' });
    let fingerprint;
    if (requestId) {
      fingerprint = crypto.createHash('sha256').update(JSON.stringify([req.body.text, chosen, sentImage, sentVoice])).digest('hex');
      const saved = q('SELECT * FROM send_receipts WHERE match_id = ? AND request_id = ?').get(before.id, requestId);
      if (saved) {
        if (saved.fingerprint !== fingerprint) return res.status(409).json({ error: 'Message identifier already used.' });
        if (saved.message_id == null) return unheard();
        const original = q('SELECT * FROM messages WHERE id = ? AND match_id = ?').get(saved.message_id, before.id);
        return res.json({ message: msgView(original), wallet: wallet(req.user), replayed: true });
      }
    }
    const remember = (messageId) => {
      if (requestId) q('INSERT INTO send_receipts VALUES (?, ?, ?, ?)').run(before.id, requestId, fingerprint, messageId);
    };
    // A recording is turned into words first. The chat is read after that, since it can change meanwhile.
    let voice = null;
    if (sentVoice != null && chosen == null && sentImage == null) {
      const found = typeof sentVoice === 'string' && VOICE_URL.exec(sentVoice);
      const data = found && Buffer.from(found[2], 'base64');
      if (!data || !data.length) return res.status(400).json({ error: 'That recording could not be read.' });
      if (data.length > RULES.maxVoiceBytes) return res.status(413).json({ error: 'That recording is too long.' });
      if (!ai) return res.status(503).json({ error: 'Voice messages need the AI model, which is switched off.' });
      if (req.body.aiEpoch !== req.user.ai_epoch || !req.user.ai_ok) return res.status(403).json({ error: 'Voice messages need AI replies, which are off in your settings.' });
      if (before.ended) return res.status(409).json({ error: 'This chat has gone quiet.' });
      if (replying.has(before.id)) return res.status(409).json({ error: 'Wait for the reply first.' });
      if (JSON.parse(before.state).care > 0) return res.status(409).json({ error: 'Please send text for now.' });
      if (req.user.energy < 1) return res.status(402).json({ error: 'Out of energy. You can still ask for help by text.' });
      // Taken last: a recording that is turned away above costs nothing and uses up none of the day's allowance.
      if (!takeAi(req.user.id)) return res.status(429).json({ error: 'Voice messages are resting for today. Type instead?' });
      const listeningEpoch = req.user.ai_epoch;
      replying.add(before.id);
      let heard = null;
      try { heard = await ai.transcribe(found[1], data); } finally {
        replying.delete(before.id);
        if (!closing) later(() => nextDate(before.id), 0);
      }
      if (closing) return res.sendStatus(503);
      req.user = getUser(req.user.id);
      if (!req.user) return res.status(404).json({ error: 'No such chat.' });
      if (!consentCurrent(req.user.id, listeningEpoch)) return res.status(403).json({ error: 'Your AI settings changed. Please try again.' });
      if (heard == null) return res.status(502).json({ error: 'That recording could not be heard. Try again.' });
      const said = heard.trim().slice(0, RULES.maxVoiceChars);
      if (declaresMinor(said)) return pauseForAge();
      if (!said) {
        // Listening is paid for, so a recording with no words in it still costs the energy.
        if (!matchRow(before.id)) return res.status(404).json({ error: 'No such chat.' });
        transact(db, () => {
          if (req.user.energy >= 1) spendEnergy(req.user);
          remember(null);
        });
        pushWallet(req.user.id);
        return unheard();
      }
      voice = { mime: found[1], data, text: said };
    }
    const m = voice ? ownMatch(req, res) : before;
    if (!m) return;
    if (m.ended && !isCrisis(str(req.body.text, 500)) && !JSON.parse(m.state).care) {
      return res.status(409).json({ error: 'This chat has gone quiet.' });
    }
    if (replying.has(m.id)) return res.status(409).json({ error: 'Wait for the reply first.' });
    const c = byId[m.character_id];
    const state = JSON.parse(m.state);
    let choiceId = null;
    if (chosen != null) {
      const pending = state.pending;
      choiceId = pending?.id ? c.prompts[pending.prompt]?.choices.findIndex((_, i) => chosen === `${pending.id}.${i}`) : -1;
      if (choiceId == null || choiceId < 0) return res.status(409).json({ error: 'That prompt has changed. Choose again.' });
    }
    let text = voice ? voice.text : str(req.body.text, 500);
    if (choiceId != null) {
      const ch = state.pending && c.prompts[state.pending.prompt]?.choices[choiceId];
      if (!ch) return res.status(400).json({ error: 'That choice is no longer available.' });
      text = ch.text;
    }
    let image = null;
    if (sentImage != null && choiceId == null) {
      const found = typeof sentImage === 'string' && IMAGE_URL.exec(sentImage);
      const data = found && Buffer.from(found[2], 'base64');
      if (!data || !data.length) return res.status(400).json({ error: 'That picture could not be read.' });
      if (data.length > RULES.maxImageBytes) return res.status(413).json({ error: 'That picture is too large.' });
      image = { mime: found[1], data };
    }
    if (!text && !image && !voice) return res.status(400).json({ error: 'Write something first.' });
    const crisis = choiceId == null && isCrisis(text);
    const support = crisis || state.care > 0;
    if (m.ended && !support) return res.status(409).json({ error: 'This chat has gone quiet.' });
    if (req.user.energy < 1 && !support) return res.status(402).json({ error: 'Out of energy.' });
    // Support is a free text conversation, never a way to upload unmetered media.
    if (support && image) {
      if (!text) return res.status(400).json({ error: 'Please send text for now.' });
      image = null;
    }
    const level = levelFor(m.score);
    // A draft queued in an earlier opt-in period must never be upgraded to AI.
    const epoch = !support && ai && req.user.ai_ok && req.body.aiEpoch === req.user.ai_epoch ? req.user.ai_epoch : null;
    const usesAi = choiceId == null && epoch != null;
    const plan = crisis ? planCrisis(state)
      : planReply(c.id, state, { text: text || 'Here’s a picture.', choiceId, name: req.user.name, level: level.level });
    if (support) for (const reply of plan.messages) reply.meta = { ...reply.meta, support: true };
    // Without a model nobody can see the picture, so the character asks about it instead of guessing.
    if (image && !usesAi && !crisis) plan.messages[0] = { kind: 'text', text: text ? 'Got the picture. Tell me the story behind it.' : 'Got your picture. What am I looking at?' };
    if (!support && !plan.repeated && level.level >= RULES.keepsakeLevel && !state.keepsakeSent && plan.delta >= 0 && !plan.messages.some((x) => x.kind === 'postcard' || x.meta?.choices)) {
      state.keepsakeSent = true;
      const k = MORE[c.id].keepsake;
      plan.messages.push({ kind: 'text', text: 'I’ve been keeping one photo back. It’s yours if you want it.' },
        { kind: 'postcard', text: k.caption, meta: { scene: k.scene, locked: true, cost: RULES.keepsakeCost } });
    }

    for (const msg of plan.messages) {
      if (msg.kind === 'postcard' && msg.meta.locked) msg.meta.cost ??= RULES.unlockCost;
    }
    const mine = transact(db, () => {
      // Asking for help is never paid for.
      if (!support) spendEnergy(req.user);
      // Answering retires the choices on the prompt it answers.
      const lastPrompt = q("SELECT * FROM messages WHERE match_id = ? AND sender = 'character' AND json_type(meta,'$.choices')='array' ORDER BY id DESC LIMIT 1").get(m.id);
      const meta = lastPrompt && JSON.parse(lastPrompt.meta);
      if (meta?.choices) {
        delete meta.choices;
        q('UPDATE messages SET meta = ? WHERE id = ?').run(JSON.stringify(meta), lastPrompt.id);
      }
      q('UPDATE matches SET state = ? WHERE id = ?').run(JSON.stringify(state), m.id);
      // The scripted answer is saved with the message, so there is one to give even if the server stops while the model writes.
      keepPending(m.id, plan.messages, plan.delta, epoch, Number(!support));
      const attachment = image || voice;
      const attachmentMeta = attachment ? { media: saveMedia(req.user.id, attachment.mime, attachment.data) } : {};
      const message = insertMessage(m.id, 'user', image ? 'image' : voice ? 'voice' : 'text', text, attachmentMeta, epoch);
      remember(message.id);
      return message;
    });
    replying.add(m.id);
    res.json({ message: msgView(mine), wallet: wallet(getUser(req.user.id)) });

    // The response has gone, so nothing below may throw: the chat would stay locked.
    const began = now();
    let offer = null;
    const origin = fromNetwork(req);
    try {
      if (!support && !plan.repeated) offer = giftFor(m, c, plan, text, level.level, origin);
      // They read it and start typing while the model writes, instead of after it.
      if (usesAi && detectIntent(text) !== 'rude' && takeAi(req.user.id)) {
        const cue = later(() => {
          if (!replying.has(m.id) || !matchRow(m.id)) return;
          markSeen(m.id, req.user.id);
          showTyping(m.id, req.user.id, 20000);
        }, 700 * pace);
        try { await writeReply(req.user, m, c, plan, { text, voice: !!voice, level }); } finally { clearTimeout(cue); timers.delete(cue); }
      }
    } catch (e) {
      console.error('Reply failed, using the scripted one:', e);
      plan.messages = plan.messages.filter((x) => !x.make);
    }
    if (closing) return;
    if (offer && plan.delta >= 0 && (offer.meta.trigger !== 'chat' || plan.delta > 0)) plan.messages.push(offer);
    try {
      deliver(m.id, plan.messages, plan.delta, { spent: now() - began, epoch, urgent: support, origin });
    } catch (e) {
      recover(m.id, e);
    }
  }));

  /** A gift comes when they ask for one, or unprompted after a warm message. */
  function giftFor(m, c, plan, text, level, origin) {
    if (plan.delta < 0) return null;
    if (asksOffer(text)) return pickOffer(m.user_id, c.id, level, 'ask', origin);
    const busy = plan.messages.some((x) => x.kind === 'postcard' || x.meta?.choices);
    return plan.delta > 0 && !busy ? pickOffer(m.user_id, c.id, level, 'chat', origin) : null;
  }

  /** Has the model write the reply and puts it in the plan in place of the scripted one. */
  async function writeReply(user, m, c, plan, { text, voice, level }) {
    const rows = q("SELECT * FROM messages WHERE match_id = ? AND ai_epoch = ? AND kind IN ('text', 'image', 'voice') ORDER BY id DESC LIMIT 12").all(m.id, user.ai_epoch).reverse();
    // Their own messages since their last picture; none in view counts as long enough ago.
    const lastPic = rows.findLastIndex((x) => x.sender === 'character' && x.kind === 'image');
    const sinceLast = lastPic < 0 ? RULES.pictureGap : rows.slice(lastPic + 1).filter((x) => x.sender === 'character').length;
    // The model is shown their last few pictures, so a follow-up question about one can be answered.
    const shown = new Set(rows.filter((x) => x.sender === 'user' && x.kind === 'image').slice(-3).map((x) => x.id));
    const history = rows.map((x) => {
      const pic = shown.has(x.id) && q('SELECT mime, data FROM media WHERE id = ? AND user_id = ?').get(str(JSON.parse(x.meta || '{}').media), user.id);
      return {
        sender: x.sender,
        text: x.sender !== 'user' && x.kind === 'image' ? `[You sent a picture] ${x.text}` : x.text,
        image: pic ? `data:${pic.mime};base64,${Buffer.from(pic.data).toString('base64')}` : null,
      };
    });
    // Only a character with a portrait can send pictures: they are made from it. Others are told not to promise one.
    const reservation = canPicture(c.id) && (ASKS_PICTURE.test(text) || sinceLast >= RULES.pictureGap) && takePicture(user.id);
    const mayPhoto = !!reservation;
    let written;
    try {
      written = await ai?.reply(c.id, history, { levelName: level.name, userName: user.name, mayPhoto });
    } finally {
      if (!closing && mayPhoto && (!written?.photo || !consentCurrent(user.id, user.ai_epoch))) {
        q('DELETE FROM picture_log WHERE rowid = ? AND user_id = ?').run(reservation, user.id);
      }
    }
    if (closing || !written || !consentCurrent(user.id, user.ai_epoch)) return;
    // The model says how the message landed, so the relationship follows the conversation, not keywords.
    // Repeating yourself still earns nothing, and the scripted rudeness check still applies.
    if (Number.isInteger(written.mood) && plan.delta > 0 && !plan.repeated) plan.delta = Math.max(-4, Math.min(3, written.mood));
    // Speaking the reply is a second paid call, so it takes its own slot; with none left the reply comes as text.
    plan.messages[0] = voice && takeAi(user.id) ? { kind: 'voice', text: written.text, make: 'speak' } : { kind: 'text', text: written.text };
    if (mayPhoto && written.photo) plan.messages.splice(1, 0, { kind: 'image', text: '', make: 'picture', prompt: written.photo });
  }

  app.post('/api/chat/:id/rekindle', (req, res) => {
    const m = ownMatch(req, res);
    if (!m) return;
    if (!m.ended) return res.status(409).json({ error: 'This chat is still going.' });
    if (JSON.parse(m.state).care > 0 || replying.has(m.id)) return res.status(409).json({ error: 'Please finish the conversation first.' });
    if (req.body.cost !== RULES.rekindleCost) return stale(res);
    const note = transact(db, () => {
      if (!spendGems(req.user, RULES.rekindleCost)) return null;
      q('UPDATE matches SET ended = 0, score = 10 WHERE id = ?').run(m.id);
      return insertMessage(m.id, 'system', 'system', `You reached out again. ${firstName(byId[m.character_id])} is willing to start over.`);
    });
    if (!note) return res.status(402).json({ error: 'Not enough gems.' });
    const fresh = matchRow(m.id);
    res.json({ match: matchView(fresh), message: msgView(note), wallet: wallet(getUser(req.user.id)) });
    deliver(m.id, [{ kind: 'text', text: 'Okay. Clean slate. Hi again.' }], 0);
  });

  app.post('/api/messages/:id/unlock', (req, res) => {
    const row = q(`SELECT messages.* FROM messages JOIN matches ON matches.id = messages.match_id
                   WHERE messages.id = ? AND matches.user_id = ?`).get(Number(req.params.id), req.user.id);
    if (!row) return res.status(404).json({ error: 'No such message.' });
    const meta = JSON.parse(row.meta);
    if (!meta.locked) return res.json({ message: msgView(row), wallet: wallet(req.user) });
    if (req.body.cost !== (meta.cost ?? RULES.unlockCost)) return stale(res);
    const paid = transact(db, () => {
      if (!spendGems(req.user, meta.cost ?? RULES.unlockCost)) return false;
      meta.locked = false;
      q('UPDATE messages SET meta = ? WHERE id = ?').run(JSON.stringify(meta), row.id);
      return true;
    });
    if (!paid) return res.status(402).json({ error: 'Not enough gems.' });
    res.json({ message: msgView({ ...row, meta: JSON.stringify(meta) }), wallet: wallet(getUser(req.user.id)) });
  });

  // --- dates -----------------------------------------------------------
  // The first date opens at Friends for energy alone; the second opens at Close and costs gems once.
  function datesOf(c) {
    return [
      { ...c.date, minLevel: RULES.dateMinLevel, gems: 0, after: MORE[c.id].afterDate },
      { ...MORE[c.id].date, minLevel: RULES.secondDateLevel, gems: RULES.secondDateGems, after: MORE[c.id].afterSecond },
    ];
  }
  const doneCount = (state, idx) => (idx === 0 ? state.datesDone || 0 : state.dates2Done || 0);

  function dateScene(c, d) {
    const dt = datesOf(c)[d.idx || 0];
    const scenes = dt.scenes;
    return {
      idx: d.idx || 0,
      title: dt.title, art: dt.art,
      sceneIndex: d.scene,
      sceneCount: scenes.length,
      progressPct: Math.round((d.scene / scenes.length) * 100),
      outcome: d.outcome || null,
      finished: d.scene >= scenes.length,
      scene: d.scene < scenes.length
        ? { text: scenes[d.scene].text, choices: scenes[d.scene].choices.map((ch, i) => ({ id: `${d.stepId}.${i}`, text: ch.text })) }
        : null,
    };
  }

  app.post('/api/date/:id/start', (req, res) => {
    const m = ownMatch(req, res);
    if (!m) return;
    const c = byId[m.character_id];
    const state = JSON.parse(m.state);
    if (m.ended) return res.status(409).json({ error: 'This chat has gone quiet.' });
    if (state.care > 0) return res.status(409).json({ error: 'Dates are paused for now.' });
    if (!state.date) {
      if (req.body.resume) return res.status(409).json({ error: 'No date is under way.' });
      const idx = req.body.idx === 1 ? 1 : 0;
      if (req.body.completed != null && req.body.completed !== doneCount(state, idx)) {
        return res.status(409).json({ error: 'This date has already finished. Refresh the chat.' });
      }
      const dt = datesOf(c)[idx];
      if (levelFor(m.score).level < dt.minLevel)
        return res.status(403).json({ error: `This date unlocks at ${LEVELS[dt.minLevel].name}.` });
      if (req.user.energy < RULES.dateEnergy) return res.status(402).json({ error: 'Not enough energy.' });
      // Gems are paid once; replays cost energy only.
      const gems = doneCount(state, idx) ? 0 : dt.gems;
      if (req.body.cost !== gems || req.body.energy !== RULES.dateEnergy || req.body.completed == null) return stale(res);
      const paid = transact(db, () => {
        if (gems && !spendGems(req.user, gems)) return false;
        q('UPDATE users SET energy = energy - ?, energy_at = ? WHERE id = ?').run(
          RULES.dateEnergy, req.user.energy >= RULES.maxEnergy ? now() : req.user.energy_at, req.user.id);
        state.date = { idx, scene: 0, gained: 0, stepId: crypto.randomUUID() };
        q('UPDATE matches SET state = ? WHERE id = ?').run(JSON.stringify(state), m.id);
        return true;
      });
      if (!paid) return res.status(402).json({ error: 'Not enough gems.' });
    }
    // Assign an identifier when resuming a date started on an earlier build.
    if (!state.date.stepId) {
      state.date.stepId = crypto.randomUUID();
      q('UPDATE matches SET state = ? WHERE id = ?').run(JSON.stringify(state), m.id);
    }
    res.json({ date: dateScene(c, state.date), wallet: wallet(getUser(req.user.id)) });
  });

  app.post('/api/date/:id/choose', (req, res) => {
    const m = ownMatch(req, res);
    if (!m) return;
    const c = byId[m.character_id];
    const state = JSON.parse(m.state);
    if (state.care > 0) return res.status(409).json({ error: 'Dates are paused for now.' });
    if (m.ended) return res.status(409).json({ error: 'This chat has gone quiet.' });
    const d = state.date;
    // Clients already return the choice id verbatim. Scoping it to one scene
    // protects old app builds too, once they load or resume the date.
    const dt = d && datesOf(c)[d.idx || 0];
    const ch = d?.stepId && dt.scenes[d.scene]?.choices.find((_, i) => req.body.choiceId === `${d.stepId}.${i}`);
    if (!ch) return res.status(409).json({ error: 'This scene has changed. Reopen the date to continue.' });
    d.scene += 1;
    d.stepId = crypto.randomUUID();
    d.outcome = ch.reply;
    d.gained += ch.delta;
    const replay = doneCount(state, d.idx || 0) > 0;
    const view = dateScene(c, d);
    const systems = transact(db, () => {
      if (view.finished) {
        state.date = null;
        if (d.idx) state.dates2Done = (state.dates2Done || 0) + 1; else state.datesDone = (state.datesDone || 0) + 1;
      }
      const saved = q('UPDATE matches SET state = ? WHERE id = ? AND state = ?').run(JSON.stringify(state), m.id, m.state);
      if (!saved.changes) return null;
      if (!view.finished) return [];
      view.gained = replay ? 0 : d.gained + RULES.dateBonus;
      const notes = [`You went on a date with ${firstName(c)}: ${dt.title}.`, ...(view.gained ? applyDelta(m.id, view.gained) : [])];
      if (!replay) {
        const fresh = matchRow(m.id);
        const offer = pickOffer(req.user.id, c.id, levelFor(fresh.score).level, 'date', fromNetwork(req));
        const followup = [{ kind: 'text', text: dt.after }, ...(offer ? [offer] : [])];
        q('INSERT INTO date_followups(match_id, messages) VALUES (?, ?)').run(m.id, JSON.stringify(followup));
      }
      return notes.map((n) => insertMessage(m.id, 'system', 'system', n));
    });
    if (!systems) return res.status(409).json({ error: 'This scene has changed. Reopen the date to continue.' });
    const fresh = q('SELECT * FROM matches WHERE id = ?').get(m.id);
    res.json({ date: view, match: matchView(fresh), messages: systems.map(msgView), wallet: wallet(getUser(req.user.id)) });
    try { nextDate(m.id); } catch (e) { recover(m.id, e); }
  });

  // --- events ----------------------------------------------------------
  // TCP may outlive a lost mobile signal. Only a recently acknowledged
  // stream suppresses push. A heartbeat token is scoped to one user's stream.
  const presence = new WeakMap();
  app.post('/api/events/ack', (req, res) => {
    for (const stream of streams.get(req.user.id) || []) {
      const state = presence.get(stream);
      if (state?.token && state.token === req.body.token) state.at = now();
    }
    res.json({ ok: true });
  });
  const hasStream = (userId) => [...(streams.get(userId) || [])].some((stream) =>
    !stream.destroyed && !stream.writableEnded && now() - presence.get(stream).at < 50000);

  app.get('/api/events', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write('retry: 2000\n\n');
    const userId = req.user.id;
    const set = streams.get(userId) || new Set();
    streams.set(userId, set);
    // A phone, a laptop and a few tabs are fine. Past that the oldest is closed, so one person cannot hold hundreds open.
    if (set.size >= MAX_STREAMS) { const [oldest] = set; set.delete(oldest); oldest.end(); }
    set.add(res);
    const state = { at: now(), token: null };
    presence.set(res, state);
    const ping = setInterval(() => {
      if (push) state.token = crypto.randomUUID();
      res.write(`event: ping\ndata: ${state.token || 1}\n\n`);
    }, 20000);
    res.on('error', () => {});
    req.on('close', () => {
      clearInterval(ping);
      set.delete(res);
      if (!set.size && streams.get(userId) === set) streams.delete(userId);
    });
  });

  ({ notify: notifyPush } = setupMobile(app, db, { push, byId, hasStream }));

  app.use(['/api', '/admin-api'], (req, res) => res.status(404).json({ error: 'No such address.' }));
  if (staticDir && fs.existsSync(staticDir)) serveSite(app, staticDir);
  app.use(jsonErrors);

  // Legacy numeric choices have no prompt identity. Upgrade only the current
  // prompt, including one still waiting to be delivered at shutdown.
  transact(db, () => {
    const legacy = q("SELECT id,state FROM matches WHERE json_type(state,'$.pending.prompt')='integer' AND json_extract(state,'$.pending.id') IS NULL").all();
    for (const { id, state } of legacy) {
      const data = JSON.parse(state);
      data.pending.id = crypto.randomUUID();
      const bind = (meta) => meta.choices.forEach((choice, i) => { choice.id = `${data.pending.id}.${i}`; });
      const row = q("SELECT id,meta FROM messages WHERE match_id=? AND sender='character' AND json_type(meta,'$.choices')='array' ORDER BY id DESC LIMIT 1").get(id);
      const meta = row && JSON.parse(row.meta);
      if (meta?.choices) {
        bind(meta);
        q('UPDATE messages SET meta=? WHERE id=?').run(JSON.stringify(meta), row.id);
      }
      const pending = q('SELECT messages FROM pending_replies WHERE match_id=?').get(id);
      if (pending) {
        const list = JSON.parse(pending.messages);
        for (const m of list) if (m.meta?.choices) bind(m.meta);
        q('UPDATE pending_replies SET messages=? WHERE match_id=?').run(JSON.stringify(list), id);
      }
      q('UPDATE matches SET state=? WHERE id=?').run(JSON.stringify(data), id);
    }
  });

  // Replies that were on their way when the server last stopped go out now, a few at a time.
  q('SELECT * FROM pending_replies ORDER BY at').all().forEach((row, n) => {
    try { deliver(row.match_id, JSON.parse(row.messages), row.delta, { lead: 700 + n * 40, epoch: row.ai_epoch }); } catch (e) { recover(row.match_id, e); }
  });

  for (const row of q('SELECT DISTINCT match_id FROM date_followups').all()) nextDate(row.match_id);

  app.close = () => {
    closing = true;
    clearInterval(tidying);
    for (const t of timers) clearTimeout(t);
    timers.clear();
    for (const s of streams.values()) for (const res of s) res.end();
  };
  return app;
}

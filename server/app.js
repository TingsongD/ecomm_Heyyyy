import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { MORE } from './more.js';
import { CHARACTERS, INTERESTS, LEVELS, byId, firstName, levelFor, publicCharacter } from './characters.js';
import { planReply, typingEta, detectIntent } from './engine.js';
import { envAi } from './ai.js';
import { setupAdmin, asksOffer } from './admin.js';
import { mobileCors, migrateMobile, setupMobile, bearer, TOKEN_HEADER } from './mobile.js';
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

const VOICE_URL = /^data:(audio\/(?:webm|ogg|mp4|mpeg|wav))(?:;codecs=[\w.,-]+)?;base64,([A-Za-z0-9+/=]+)$/;
const IMAGE_URL = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/;
// Only a request for a picture counts: "show me what you mean" or "I can't picture it" does not start a paid generation.
// Whole words only, so "picked" or "pickles" is not a picture request.
export const ASKS_PICTURE = /\b(?:photos?|pics?|selfies?|snapshots?|show me (?:you|your)|(?:send|take|draw)(?: me)? (?:a |another |one )?(?:pictures?|images?|drawings?))\b/i;

export function createApp(db, { pace = 1, staticDir, ai: baseAi = envAi(), adminPassword = process.env.ADMIN_PASSWORD, push = envPush(), appOrigins } = {}) {
  const app = express();
  migrateMobile(db);
  // The store apps call the API from their own origin.
  mobileCors(app, appOrigins);
  app.disable('x-powered-by');
  // Behind a proxy (Render, Fly, Cloudflare), set TRUST_PROXY (for example to 1) so req.ip and req.secure are the visitor's.
  if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self)',
    });
    next();
  });
  // The admin can switch the model off; replies are then scripted.
  let ai = baseAi;
  // Only sending a message carries a picture, so only that route takes a large body.
  app.use('/api/chat/:id/send', express.json({ limit: '3mb' }));
  // An offer can carry a pool of up to 5,000 pasted codes, which does not fit the usual limit.
  app.use('/admin-api/offers', express.json({ limit: '400kb' }));
  app.use(express.json({ limit: '20kb' }));

  const streams = new Map(); // userId -> Set<res>
  let notifyPush = () => {};
  const emit = (userId, event, data) => {
    for (const res of streams.get(userId) || []) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    // Nobody has the app open: a new message goes to their phone instead.
    if (event === 'new_message') notifyPush(userId, data);
  };

  const q = (sql) => db.prepare(sql);
  const now = () => Date.now();

  const { pickOffer, grantOffer, markCopied } = setupAdmin(app, db, {
    RULES, password: adminPassword, hasAi: !!baseAi, getAi: () => ai, setAi: (on) => { ai = on ? baseAi : null; },
  });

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
    };
  }

  const getUser = (id) => {
    const u = q('SELECT * FROM users WHERE id = ?').get(id);
    return u ? regen(u) : null;
  };

  const newUsers = new Map(); // network address -> times it started a new player in the last hour
  app.use('/api', (req, res, next) => {
    const cookie = /(?:^|;\s*)wl_uid=([a-f0-9]{32})/.exec(req.headers.cookie || '');
    // The apps send the id as a bearer token instead of a cookie.
    let id = bearer(req) || cookie?.[1];
    let user = id && getUser(id);
    if (!user) {
      const hourAgo = now() - 3600000;
      for (const [k, v] of newUsers) if (!v.some((t) => t > hourAgo)) newUsers.delete(k);
      const from = req.ip || req.socket.remoteAddress || '';
      const recent = (newUsers.get(from) || []).filter((t) => t > hourAgo);
      if (recent.length >= RULES.newUsersPerHour) return res.status(429).json({ error: 'Too many new visitors from this network. Try again later.' });
      newUsers.set(from, [...recent, now()]);
      id = crypto.randomBytes(16).toString('hex');
      q('INSERT INTO users (id, energy, energy_at, gems, created_at) VALUES (?, ?, ?, ?, ?)').run(
        id, RULES.maxEnergy, now(), RULES.startGems, now());
      const https = req.secure || req.headers['x-forwarded-proto'] === 'https';
      res.setHeader('Set-Cookie', `wl_uid=${id}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${https ? '; Secure' : ''}`);
      res.setHeader(TOKEN_HEADER, id);
      user = getUser(id);
    }
    req.user = user;
    next();
  });

  const me = (user) => ({
    name: user.name,
    aiOk: !!user.ai_ok,
    interests: JSON.parse(user.interests),
    onboarded: !!user.name,
    wallet: wallet(user),
  });

  app.get('/api/me', (req, res) => {
    res.json({ me: me(req.user), interests: INTERESTS, levels: LEVELS, rules: RULES });
  });

  app.post('/api/onboarding', (req, res) => {
    const name = String(req.body.name || '').trim().slice(0, 30);
    if (!name) return res.status(400).json({ error: 'Tell us what to call you.' });
    const interests = (Array.isArray(req.body.interests) ? req.body.interests : []).filter((i) => INTERESTS.includes(i));
    q('UPDATE users SET name = ?, interests = ? WHERE id = ?').run(name, JSON.stringify(interests), req.user.id);
    // The apps ask first whether replies may be written by the AI model.
    if (typeof req.body.aiOk === 'boolean') q('UPDATE users SET ai_ok = ? WHERE id = ?').run(req.body.aiOk ? 1 : 0, req.user.id);
    res.json({ me: me(getUser(req.user.id)) });
  });

  app.post('/api/reset', (req, res) => {
    const ids = q('SELECT id FROM matches WHERE user_id = ?').all(req.user.id).map((m) => m.id);
    for (const id of ids) q('DELETE FROM messages WHERE match_id = ?').run(id);
    q('DELETE FROM media WHERE user_id = ?').run(req.user.id);
    q('DELETE FROM matches WHERE user_id = ?').run(req.user.id);
    q('DELETE FROM swipes WHERE user_id = ?').run(req.user.id);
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
    if (req.user.energy >= RULES.maxEnergy) return res.status(409).json({ error: 'Energy is already full.' });
    if (!spendGems(req.user, RULES.refillCost)) return res.status(402).json({ error: 'Not enough gems.' });
    q('UPDATE users SET energy = ?, energy_at = ? WHERE id = ?').run(RULES.maxEnergy, now(), req.user.id);
    res.json({ wallet: wallet(getUser(req.user.id)) });
  });

  // --- deck ------------------------------------------------------------
  app.get('/api/deck', (req, res) => {
    const swiped = new Set(q('SELECT character_id FROM swipes WHERE user_id = ?').all(req.user.id).map((s) => s.character_id));
    const mine = JSON.parse(req.user.interests);
    const deck = CHARACTERS.filter((c) => !c.hidden && !swiped.has(c.id))
      .map((c) => ({ ...publicCharacter(c), shared: c.interests.filter((i) => mine.includes(i)) }))
      .sort((a, b) => b.shared.length - a.shared.length);
    const passed = q('SELECT COUNT(*) AS n FROM swipes WHERE user_id = ? AND liked = 0').get(req.user.id).n;
    res.json({ deck, passed });
  });

  app.post('/api/swipe/undo', (req, res) => {
    const r = q('DELETE FROM swipes WHERE user_id = ? AND character_id = ? AND liked = 0').run(req.user.id, String(req.body.characterId));
    if (!r.changes) return res.status(409).json({ error: 'Nothing to undo.' });
    res.json({ ok: true });
  });

  app.post('/api/deck/reshuffle', (req, res) => {
    q('DELETE FROM swipes WHERE user_id = ? AND liked = 0').run(req.user.id);
    res.json({ ok: true });
  });

  app.post('/api/swipe', (req, res) => {
    const c = byId[req.body.characterId];
    if (!c) return res.status(404).json({ error: 'Unknown character.' });
    const liked = req.body.like ? 1 : 0;
    q('INSERT OR REPLACE INTO swipes (user_id, character_id, liked) VALUES (?, ?, ?)').run(req.user.id, c.id, liked);
    if (!liked) return res.json({ match: null });
    q('INSERT OR IGNORE INTO matches (user_id, character_id, created_at) VALUES (?, ?, ?)').run(req.user.id, c.id, now());
    const match = q('SELECT * FROM matches WHERE user_id = ? AND character_id = ?').get(req.user.id, c.id);
    const count = q('SELECT COUNT(*) AS n FROM messages WHERE match_id = ?').get(match.id).n;
    if (!count) deliver(match.id, [{ kind: 'text', text: c.opener }], 0, 1500);
    res.json({ match: matchView(match) });
  });

  // --- matches & chat --------------------------------------------------
  const msgView = (m) => {
    let meta = JSON.parse(m.meta);
    // A locked postcard reveals neither its caption nor which picture it is.
    if (m.kind === 'postcard' && meta.locked) meta = { locked: true, cost: meta.cost || RULES.unlockCost };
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
      unread,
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

  app.get('/api/matches', (req, res) => {
    const rows = q('SELECT * FROM matches WHERE user_id = ?').all(req.user.id);
    const list = rows.map(matchView).sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0));
    res.json({ matches: list });
  });

  app.get('/api/chat/:id/messages', (req, res) => {
    const m = ownMatch(req, res);
    if (!m) return;
    const rows = q('SELECT * FROM messages WHERE match_id = ? ORDER BY id').all(m.id);
    res.json({ messages: rows.map(msgView), match: matchView(m), typing: replying.has(m.id) });
  });

  app.post('/api/chat/:id/read', (req, res) => {
    const m = ownMatch(req, res);
    if (!m) return;
    q("UPDATE messages SET seen = 1 WHERE match_id = ? AND sender != 'user'").run(m.id);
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
    q('INSERT INTO picture_log (user_id, at) VALUES (?, ?)').run(userId, now());
    return true;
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
    const row = q('SELECT mime, data FROM media WHERE id = ? AND user_id = ?').get(String(req.params.id), req.user.id);
    if (!row) return res.status(404).json({ error: 'No such picture.' });
    const data = Buffer.from(row.data);
    res.set({ 'Content-Type': row.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' });
    // Safari only plays audio it can fetch in byte ranges.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (!range || (!range[1] && !range[2])) return res.send(data);
    const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
    if (start > end) return res.status(416).set('Content-Range', `bytes */${data.length}`).end();
    res.status(206).set('Content-Range', `bytes ${start}-${end}/${data.length}`).send(data.subarray(start, end + 1));
  });

  function insertMessage(matchId, sender, kind, text, meta = {}) {
    const r = q('INSERT INTO messages (match_id, sender, kind, text, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      matchId, sender, kind, text, JSON.stringify(meta), now());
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

  const typing = new Set();
  // Matches with a reply still being delivered; no new message is accepted until it finishes.
  const replying = new Set();
  const timers = new Set();
  const later = (fn, ms) => {
    const t = setTimeout(() => { timers.delete(t); fn(); }, ms * pace);
    timers.add(t);
  };

  /** Sends the character's messages one at a time with a typing indicator before each. */
  function deliver(matchId, messages, delta, leadMs = 700) {
    const match = q('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!match) return replying.delete(matchId);
    const userId = match.user_id;
    const exists = () => q('SELECT 1 FROM matches WHERE id = ?').get(matchId);
    const stop = () => { typing.delete(matchId); replying.delete(matchId); };
    replying.add(matchId);
    let i = 0;
    const step = () => {
      if (!exists()) return stop();
      const msg = messages[i];
      const eta = msg.make && msg.kind !== 'voice' ? 20000 : typingEta(msg.text);
      typing.add(matchId);
      emit(userId, 'typing', { matchId, etaMs: eta * pace });
      // A generated picture takes as long as the model does; if it fails, the message is skipped.
      // The model can be switched off while a reply is queued; that counts as a failure too.
      const ready = msg.make ? Promise.resolve().then(msg.make).catch(() => null) : null;
      const land = (made) => {
        typing.delete(matchId);
        if (!exists()) return stop();
        if (msg.make && !made && msg.kind !== 'voice') {
          i += 1;
          if (i < messages.length) return later(step, 300);
          // Nothing else is coming, so tell the browser the character has stopped typing.
          emit(userId, 'new_message', { matchId, messages: [], match: matchView(q('SELECT * FROM matches WHERE id = ?').get(matchId)), delta: 0 });
          return stop();
        }
        // An offer that ran out while the character was typing is not sent.
        const om = msg.kind === 'offer' && q('SELECT character_id, score FROM matches WHERE id = ?').get(matchId);
        const code = om && grantOffer(msg.meta.offerId, userId, matchId, om.character_id, levelFor(om.score).level);
        if (code) msg.meta = { ...msg.meta, code };
        if (msg.kind === 'offer' && !code) {
          i += 1;
          if (i < messages.length) return later(step, 300);
          emit(userId, 'new_message', { matchId, messages: [], match: matchView(q('SELECT * FROM matches WHERE id = ?').get(matchId)), delta: 0 });
          return stop();
        }
        // A voice reply that could not be spoken arrives as text instead.
        const row = insertMessage(matchId, 'character', msg.make && !made ? 'text' : msg.kind, msg.text, made ? { media: saveMedia(userId, made.mime, made.data) } : msg.meta || {});
        const notes = i === 0 && delta ? applyDelta(matchId, delta) : [];
        const systems = notes.map((n) => insertMessage(matchId, 'system', 'system', n));
        const fresh = q('SELECT * FROM matches WHERE id = ?').get(matchId);
        emit(userId, 'new_message', {
          matchId, messages: [row, ...systems].map(msgView), match: matchView(fresh), delta: i === 0 ? delta : 0,
        });
        if (notes.length) pushWallet(userId);
        // A new level can come with a gift card or code from the admin's offers.
        if (notes.some((n) => n.includes(' are now ')) && !fresh.ended && !messages.some((x) => x.kind === 'offer')) {
          const offer = pickOffer(userId, fresh.character_id, levelFor(fresh.score).level, 'level_up');
          if (offer) messages.push(offer);
        }
        i += 1;
        if (i < messages.length && !fresh.ended) return later(step, 600);
        if (messages.slice(i).some((x) => x.kind === 'postcard')) {
          // The chat ended before the postcard went out, so it can be sent again later.
          const state = JSON.parse(fresh.state);
          state.postcardSent = false;
          q('UPDATE matches SET state = ? WHERE id = ?').run(JSON.stringify(state), matchId);
        }
        stop();
      };
      if (ready) ready.then(land); else later(land, eta);
    };
    later(() => {
      if (!exists()) return stop();
      q("UPDATE messages SET seen = 1 WHERE match_id = ? AND sender = 'user'").run(matchId);
      emit(userId, 'read', { matchId });
      step();
    }, leadMs);
  }

  const spendEnergy = (user) => q('UPDATE users SET energy = energy - 1, energy_at = ? WHERE id = ?').run(
    user.energy >= RULES.maxEnergy ? now() : user.energy_at, user.id);

  app.post('/api/chat/:id/send', async (req, res) => {
    // A recording is turned into words first. The chat is read after that, since it can change meanwhile.
    let voice = null;
    if (req.body.voice != null && req.body.choiceId == null && req.body.image == null) {
      const found = VOICE_URL.exec(String(req.body.voice));
      const data = found && Buffer.from(found[2], 'base64');
      if (!data || !data.length) return res.status(400).json({ error: 'That recording could not be read.' });
      if (data.length > RULES.maxVoiceBytes) return res.status(413).json({ error: 'That recording is too long.' });
      if (!ai) return res.status(503).json({ error: 'Voice messages need the AI model, which is switched off.' });
      if (!req.user.ai_ok) return res.status(403).json({ error: 'Voice messages need AI replies, which are off in your settings.' });
      if (!takeAi(req.user.id)) return res.status(429).json({ error: 'Voice messages are resting for today. Type instead?' });
      const before = ownMatch(req, res);
      if (!before) return;
      if (before.ended) return res.status(409).json({ error: 'This chat has gone quiet.' });
      if (replying.has(before.id)) return res.status(409).json({ error: 'Wait for the reply first.' });
      if (req.user.energy < 1) return res.status(402).json({ error: 'Out of energy.' });
      replying.add(before.id);
      let heard = null;
      try { heard = await ai.transcribe(found[1], data); } finally { replying.delete(before.id); }
      req.user = getUser(req.user.id);
      if (!req.user) return res.status(404).json({ error: 'No such chat.' });
      if (heard == null) return res.status(502).json({ error: 'That recording could not be heard. Try again.' });
      const said = heard.trim().slice(0, RULES.maxVoiceChars);
      if (!said) {
        // Listening is paid for, so a recording with no words in it still costs the energy.
        if (req.user.energy >= 1) { spendEnergy(req.user); pushWallet(req.user.id); }
        return res.status(422).json({ error: 'Could not make out any words in that recording.' });
      }
      voice = { mime: found[1], data, text: said };
    }
    const m = ownMatch(req, res);
    if (!m) return;
    if (m.ended) return res.status(409).json({ error: 'This chat has gone quiet.' });
    if (replying.has(m.id)) return res.status(409).json({ error: 'Wait for the reply first.' });
    const c = byId[m.character_id];
    const state = JSON.parse(m.state);
    const choiceId = Number.isInteger(req.body.choiceId) ? req.body.choiceId : null;
    let text = voice ? voice.text : String(req.body.text || '').trim().slice(0, 500);
    if (choiceId != null) {
      const ch = state.pending && c.prompts[state.pending.prompt]?.choices[choiceId];
      if (!ch) return res.status(400).json({ error: 'That choice is no longer available.' });
      text = ch.text;
    }
    let image = null;
    if (req.body.image != null && choiceId == null) {
      const found = IMAGE_URL.exec(String(req.body.image));
      const data = found && Buffer.from(found[2], 'base64');
      if (!data || !data.length) return res.status(400).json({ error: 'That picture could not be read.' });
      if (data.length > RULES.maxImageBytes) return res.status(413).json({ error: 'That picture is too large.' });
      image = { mime: found[1], data, url: req.body.image };
    }
    if (!text && !image && !voice) return res.status(400).json({ error: 'Write something first.' });
    if (req.user.energy < 1) return res.status(402).json({ error: 'Out of energy.' });
    spendEnergy(req.user);
    // Answering retires the choices on the prompt it answers.
    const lastPrompt = q("SELECT * FROM messages WHERE match_id = ? AND sender = 'character' ORDER BY id DESC LIMIT 1").get(m.id);
    if (lastPrompt) {
      const meta = JSON.parse(lastPrompt.meta);
      if (meta.choices) {
        delete meta.choices;
        q('UPDATE messages SET meta = ? WHERE id = ?').run(JSON.stringify(meta), lastPrompt.id);
      }
    }
    replying.add(m.id);
    const mine = image
      ? insertMessage(m.id, 'user', 'image', text, { media: saveMedia(req.user.id, image.mime, image.data) })
      : voice ? insertMessage(m.id, 'user', 'voice', text, { media: saveMedia(req.user.id, voice.mime, voice.data) })
        : insertMessage(m.id, 'user', 'text', text);
    const plan = planReply(c.id, state, { text: text || 'Here’s a picture.', choiceId, name: req.user.name, level: levelFor(m.score).level });
    // Without a model nobody can see the picture, so the character asks about it instead of guessing.
    if (image && !(ai && req.user.ai_ok)) plan.messages[0] = { kind: 'text', text: text ? 'Got the picture. Tell me the story behind it.' : 'Got your picture. What am I looking at?' };
    if (levelFor(m.score).level >= RULES.keepsakeLevel && !state.keepsakeSent && plan.delta >= 0 && !plan.messages.some((x) => x.kind === 'postcard' || x.meta?.choices)) {
      state.keepsakeSent = true;
      const k = MORE[c.id].keepsake;
      plan.messages.push({ kind: 'text', text: 'I’ve been keeping one photo back. It’s yours if you want it.' },
        { kind: 'postcard', text: k.caption, meta: { scene: k.scene, locked: true, cost: RULES.keepsakeCost } });
    }
    q('UPDATE matches SET state = ? WHERE id = ?').run(JSON.stringify(state), m.id);
    res.json({ message: msgView(mine), wallet: wallet(getUser(req.user.id)) });

    // The response has gone, so nothing below may throw: an error would stop the process and leave the chat locked.
    try {
      await writeReply();
    } catch (e) {
      console.error('Reply failed:', e);
      try { deliver(m.id, plan.messages.filter((x) => !x.make), plan.delta); } catch (e2) {
        console.error('Scripted fallback failed:', e2);
        replying.delete(m.id);
        typing.delete(m.id);
        emit(req.user.id, 'new_message', { matchId: m.id, messages: [], match: matchView(m), delta: 0 });
      }
    }

    async function writeReply() {
    // A gift comes when they ask for one, or unprompted after a warm message.
    const busy = plan.messages.some((x) => x.kind === 'postcard' || x.meta?.choices);
    const offer = plan.delta < 0 ? null
      : asksOffer(text) ? pickOffer(req.user.id, c.id, levelFor(m.score).level, 'ask')
        : plan.delta > 0 && !busy ? pickOffer(req.user.id, c.id, levelFor(m.score).level, 'chat') : null;
    if (choiceId == null && ai && req.user.ai_ok && (image || detectIntent(text) !== 'rude') && takeAi(req.user.id)) {
      const rows = q("SELECT * FROM messages WHERE match_id = ? AND kind IN ('text', 'image', 'voice') ORDER BY id DESC LIMIT 12").all(m.id).reverse();
      // Her own messages since her last picture; none in view counts as long enough ago.
      const lastPic = rows.findLastIndex((r) => r.sender === 'character' && r.kind === 'image');
      const sinceLast = lastPic < 0 ? RULES.pictureGap : rows.slice(lastPic + 1).filter((r) => r.sender === 'character').length;
      // The model is shown their last few pictures, so a follow-up question about one can be answered.
      const shown = new Set(rows.filter((r) => r.sender === 'user' && r.kind === 'image').slice(-3).map((r) => r.id));
      const history = rows.map((r) => {
        const pic = shown.has(r.id) && q('SELECT mime, data FROM media WHERE id = ? AND user_id = ?').get(String(JSON.parse(r.meta || '{}').media), req.user.id);
        return {
          sender: r.sender,
          text: r.sender !== 'user' && r.kind === 'image' ? `[You sent a picture] ${r.text}` : r.text,
          image: pic ? `data:${pic.mime};base64,${Buffer.from(pic.data).toString('base64')}` : null,
        };
      });
      const mayPhoto = (ASKS_PICTURE.test(text) || sinceLast >= RULES.pictureGap) && takePicture(req.user.id);
      const written = await ai.reply(c.id, history, { levelName: levelFor(m.score).name, userName: req.user.name, mayPhoto, offer: offer?.meta });
      // A picture that was allowed but not sent does not count against the cap.
      if (mayPhoto && !written?.photo) q('DELETE FROM picture_log WHERE rowid = (SELECT MAX(rowid) FROM picture_log WHERE user_id = ?)').run(req.user.id);
      if (written) {
        // The model says how the message landed, so the relationship follows the conversation, not keywords.
        // Repeating yourself still earns nothing, and the scripted rudeness check still applies.
        if (Number.isInteger(written.mood) && plan.delta !== 0) plan.delta = Math.max(-4, Math.min(3, written.mood));
        // Speaking the reply is a second paid call, so it takes its own slot; with none left the reply comes as text.
        plan.messages[0] = voice && takeAi(req.user.id)
          ? { kind: 'voice', text: written.text, make: () => ai.speak(c.id, written.text) }
          : { kind: 'text', text: written.text };
        if (written.photo) plan.messages.splice(1, 0, { kind: 'image', text: '', make: () => ai.picture(c.id, written.photo) });
      }
    }
    if (offer) plan.messages.push(offer);
    deliver(m.id, plan.messages, plan.delta);
    }
  });

  app.post('/api/chat/:id/rekindle', (req, res) => {
    const m = ownMatch(req, res);
    if (!m) return;
    if (!m.ended) return res.status(409).json({ error: 'This chat is still going.' });
    if (!spendGems(req.user, RULES.rekindleCost)) return res.status(402).json({ error: 'Not enough gems.' });
    q('UPDATE matches SET ended = 0, score = 10 WHERE id = ?').run(m.id);
    const first = firstName(byId[m.character_id]);
    const note = insertMessage(m.id, 'system', 'system', `You reached out again. ${first} is willing to start over.`);
    const fresh = q('SELECT * FROM matches WHERE id = ?').get(m.id);
    res.json({ match: matchView(fresh), message: msgView(note), wallet: wallet(getUser(req.user.id)) });
    deliver(m.id, [{ kind: 'text', text: 'Okay. Clean slate. Hi again.' }], 0);
  });

  app.post('/api/messages/:id/unlock', (req, res) => {
    const row = q(`SELECT messages.* FROM messages JOIN matches ON matches.id = messages.match_id
                   WHERE messages.id = ? AND matches.user_id = ?`).get(Number(req.params.id), req.user.id);
    if (!row) return res.status(404).json({ error: 'No such message.' });
    const meta = JSON.parse(row.meta);
    if (!meta.locked) return res.json({ message: msgView(row), wallet: wallet(req.user) });
    if (!spendGems(req.user, meta.cost || RULES.unlockCost)) return res.status(402).json({ error: 'Not enough gems.' });
    meta.locked = false;
    q('UPDATE messages SET meta = ? WHERE id = ?').run(JSON.stringify(meta), row.id);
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
      title: dt.title,
      sceneIndex: d.scene,
      sceneCount: scenes.length,
      progressPct: Math.round((d.scene / scenes.length) * 100),
      outcome: d.outcome || null,
      finished: d.scene >= scenes.length,
      scene: d.scene < scenes.length
        ? { text: scenes[d.scene].text, choices: scenes[d.scene].choices.map((ch, i) => ({ id: i, text: ch.text })) }
        : null,
    };
  }

  app.post('/api/date/:id/start', (req, res) => {
    const m = ownMatch(req, res);
    if (!m) return;
    const c = byId[m.character_id];
    const state = JSON.parse(m.state);
    if (m.ended) return res.status(409).json({ error: 'This chat has gone quiet.' });
    if (!state.date) {
      if (req.body.resume) return res.status(409).json({ error: 'No date is under way.' });
      const idx = req.body.idx === 1 ? 1 : 0;
      const dt = datesOf(c)[idx];
      if (levelFor(m.score).level < dt.minLevel)
        return res.status(403).json({ error: `This date unlocks at ${LEVELS[dt.minLevel].name}.` });
      if (req.user.energy < RULES.dateEnergy) return res.status(402).json({ error: 'Not enough energy.' });
      // Gems are paid once; replays cost energy only.
      const gems = doneCount(state, idx) ? 0 : dt.gems;
      if (gems && !spendGems(req.user, gems)) return res.status(402).json({ error: 'Not enough gems.' });
      q('UPDATE users SET energy = energy - ?, energy_at = ? WHERE id = ?').run(
        RULES.dateEnergy, req.user.energy >= RULES.maxEnergy ? now() : req.user.energy_at, req.user.id);
      state.date = { idx, scene: 0, gained: 0 };
      q('UPDATE matches SET state = ? WHERE id = ?').run(JSON.stringify(state), m.id);
    }
    res.json({ date: dateScene(c, state.date), wallet: wallet(getUser(req.user.id)) });
  });

  app.post('/api/date/:id/choose', (req, res) => {
    const m = ownMatch(req, res);
    if (!m) return;
    const c = byId[m.character_id];
    const state = JSON.parse(m.state);
    const d = state.date;
    const dt = d && datesOf(c)[d.idx || 0];
    const ch = d && dt.scenes[d.scene]?.choices[req.body.choiceId];
    if (!ch) return res.status(400).json({ error: 'That choice is not available.' });
    d.scene += 1;
    d.outcome = ch.reply;
    d.gained += ch.delta;
    const replay = doneCount(state, d.idx || 0) > 0;
    const view = dateScene(c, d);
    let systems = [];
    if (view.finished) {
      state.date = null;
      if (d.idx) state.dates2Done = (state.dates2Done || 0) + 1; else state.datesDone = (state.datesDone || 0) + 1;
    }
    q('UPDATE matches SET state = ? WHERE id = ?').run(JSON.stringify(state), m.id);
    if (view.finished) {
      // Replays are for the story; only the first run moves the relationship.
      const gain = replay ? 0 : d.gained + RULES.dateBonus;
      const first = firstName(c);
      const notes = [`You went on a date with ${first}: ${dt.title}.`, ...(gain ? applyDelta(m.id, gain) : [])];
      systems = notes.map((n) => insertMessage(m.id, 'system', 'system', n));
      view.gained = gain;
    }
    const fresh = q('SELECT * FROM matches WHERE id = ?').get(m.id);
    res.json({ date: view, match: matchView(fresh), messages: systems.map(msgView), wallet: wallet(getUser(req.user.id)) });
    // The character brings the date up afterwards, the first time through.
    if (view.finished && !replay && !fresh.ended && !replying.has(m.id)) {
      const offer = pickOffer(req.user.id, c.id, levelFor(fresh.score).level, 'date');
      deliver(m.id, [{ kind: 'text', text: dt.after }, ...(offer ? [offer] : [])], 0, 2500);
    }
  });

  // --- events ----------------------------------------------------------
  app.get('/api/events', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write('retry: 2000\n\n');
    const set = streams.get(req.user.id) || new Set();
    streams.set(req.user.id, set);
    set.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => { clearInterval(ping); set.delete(res); });
  });

  ({ notify: notifyPush } = setupMobile(app, db, { push, byId, hasStream: (userId) => (streams.get(userId)?.size || 0) > 0 }));

  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir, { index: false, maxAge: '1h' }));
    app.get('*', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(staticDir, 'index.html')));
  }

  app.close = () => { for (const t of timers) clearTimeout(t); for (const s of streams.values()) for (const r of s) r.end(); };
  return app;
}

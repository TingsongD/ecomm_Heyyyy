import crypto from 'node:crypto';
import { CHARACTERS, LEVELS, publicCharacter } from './characters.js';
import { prepared, transact } from './db.js';
import { str } from './http.js';
import { deleteUser } from './mobile.js';

// Rules the admin may change, with the smallest value each accepts.
const EDITABLE = {
  maxEnergy: 1, regenMs: 1000, startGems: 0, dailyGems: 0, levelUpGems: 0, refillCost: 0, unlockCost: 0, rekindleCost: 0,
  dateEnergy: 0, dateBonus: 0, secondDateGems: 0, keepsakeCost: 0, pictureGap: 1, userPicturesPerDay: 0, picturesPerDay: 0,
  giftMinLevel: 0, giftsPerMonth: 0, aiPerUserPerDay: 0, aiPerDay: 0, newUsersPerHour: 1,
};
const CHARACTER_FIELDS = ['role', 'tagline', 'bio'];
export const OFFER_TRIGGERS = ['level_up', 'date', 'ask', 'chat', 'any'];
const DAY = 86400000;
const OFFER_KINDS = ['coupon', 'gift_card'];
const ASKS_OFFER = /\b(coupons?|gift ?cards?|vouchers?|discounts?|promo(?: ?codes?)?)\b/i;
// Agreements and shopping anecdotes often contain "have a deal" or "got a deal".
// Require request language or a short request at the start of a sentence.
const DEAL_REQUEST = /(?:\b(?:do you have|have you got|can i (?:get|have)|show me|give me|looking for|are there)\s+|(?:^|[.!?,])\s*(?:(?:hey|please)\s+)?(?:(?:got|have)\s+|(?=any\b)))(?:(?:a|any|some)\s+)?(?:good\s+)?deals?\b/i;
// Pasted codes for an offer's pool: one per line or comma-separated.
const parseCodes = (v) => [...new Set((typeof v === 'string' ? v : '').split(/[\n,]+/).map((x) => x.trim()).filter(Boolean))];
export const asksOffer = (text) => ASKS_OFFER.test(text || '') || DEAL_REQUEST.test(text || '');

const DEFAULT_CHARACTERS = Object.fromEntries(CHARACTERS.map((c) => [c.id, Object.fromEntries(CHARACTER_FIELDS.map((f) => [f, c[f]]))]));

export function setupAdmin(app, db, { RULES, password = process.env.ADMIN_PASSWORD, getAi, setAi, hasAi }) {
  const q = prepared(db);
  const defaults = { ...RULES };
  const setting = (key, fallback) => {
    const row = q('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? JSON.parse(row.value) : fallback;
  };
  const save = (key, value) => q('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));

  // Saved settings apply from start-up.
  const applyRules = () => {
    Object.assign(RULES, defaults, setting('rules', {}));
    RULES.giftMinLevel = Math.min(RULES.giftMinLevel, LEVELS.length - 1);
  };
  const applyCharacters = () => {
    const saved = setting('characters', {});
    for (const c of CHARACTERS) Object.assign(c, DEFAULT_CHARACTERS[c.id], saved[c.id]?.fields, { hidden: !!saved[c.id]?.hidden });
  };
  applyRules();
  applyCharacters();
  if (setting('aiOff', false)) setAi(false);

  // --- offers the characters hand out ------------------------------------
  // Snapshot legacy grants from the original card before reset/deletion can
  // remove it. A later edit to the offer cannot establish what was issued.
  transact(db, () => db.exec(`
    UPDATE offer_grants AS g SET details = COALESCE((
      SELECT json_remove(m.meta, '$.code') FROM messages m
      WHERE m.match_id=g.match_id AND m.kind='offer' AND json_valid(m.meta)
        AND json_extract(m.meta,'$.offerId')=g.offer_id
        AND json_extract(m.meta,'$.code')=g.code COLLATE NOCASE
      LIMIT 1), '{}')
      WHERE details IS NULL;
    INSERT OR IGNORE INTO reserved_gifts
      SELECT code FROM offers WHERE kind='gift_card' AND code != '';
    INSERT OR IGNORE INTO reserved_gifts SELECT code FROM offer_grants
      WHERE json_extract(details,'$.kind') IS NOT 'coupon' AND code IS NOT NULL AND code != '';
    INSERT OR IGNORE INTO reserved_gifts SELECT json_extract(meta,'$.code') FROM messages
      WHERE kind='offer' AND json_valid(meta) AND json_extract(meta,'$.kind')='gift_card'
        AND json_extract(meta,'$.code') IS NOT NULL;
  `));
  const reserved = (code) => q('SELECT 1 FROM reserved_gifts WHERE code = ?').get(code);
  // Preserve historical grants, but retire unpooled gift cards, including pending sends.
  q(`UPDATE offers SET active = 0 WHERE kind = 'gift_card' AND active = 1
     AND NOT EXISTS (SELECT 1 FROM offer_codes p WHERE p.offer_id = offers.id)`).run();
  const available = `p.user_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM reserved_gifts r WHERE r.code=p.code)
    AND NOT EXISTS (
    SELECT 1 FROM offer_grants g WHERE g.code = p.code COLLATE NOCASE)`;
  const offerView = (o) => ({
    id: o.id, kind: o.kind, title: o.title, code: o.code, value: o.value, description: o.description, trigger: o.trigger,
    minLevel: Math.max(o.min_level, RULES.giftMinLevel), maxGrants: o.max_grants, expiresAt: o.expires_at, redeemBy: o.redeem_by, active: !!o.active,
    granted: q('SELECT COUNT(*) AS n FROM offer_grants WHERE offer_id = ?').get(o.id).n,
    copied: q('SELECT COUNT(*) AS n FROM offer_grants WHERE offer_id = ? AND copied_at IS NOT NULL').get(o.id).n,
    // Only coupons can be shared. Previously issued codes stay reserved across offers.
    pool: q('SELECT COUNT(*) AS n FROM offer_codes WHERE offer_id = ?').get(o.id).n,
    poolLeft: q(`SELECT COUNT(*) AS n FROM offer_codes p WHERE p.offer_id = ? AND ${available}`).get(o.id).n,
  });
  const hasPool = (offerId) => !!q('SELECT 1 FROM offer_codes WHERE offer_id = ? LIMIT 1').get(offerId);
  // Pools are single-use across offers, even after deletion or an edit.
  const inPool = (code) => q('SELECT 1 FROM offer_codes WHERE code = ? COLLATE NOCASE LIMIT 1').get(code);
  const used = (code) => q('SELECT 1 FROM offer_grants WHERE code = ? COLLATE NOCASE LIMIT 1').get(code);

  // Each character sends one person at most giftsPerMonth gifts in a calendar month (UTC), and none below giftMinLevel.
  const monthStart = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };
  const mayGift = (userId, characterId) =>
    q('SELECT COUNT(*) AS n FROM offer_grants WHERE user_id = ? AND character_id = ? AND at >= ?').get(userId, characterId, monthStart()).n < RULES.giftsPerMonth;

  // Bind each pending gift to the initiating request. Only a keyed digest
  // is kept while the offer is pending and for the rolling network limit.
  const giftKey = setting('giftKey', null) || crypto.randomBytes(32).toString('hex');
  if (!setting('giftKey', null)) save('giftKey', giftKey);
  const giftNetwork = (address) => address ? crypto.createHmac('sha256', giftKey).update(address).digest('hex') : null;

  // Run the same checks at selection and inside the delivery transaction.
  function eligible(userId, characterId, level, trigger, network, offerId = null) {
    if (level < RULES.giftMinLevel || !mayGift(userId, characterId)) return null;
    const now = Date.now();
    const yesterday = now - DAY;
    const cardAllowed = network && q(`SELECT 1 FROM users WHERE id=? AND created_at<=? AND age_hold=0
      AND NOT EXISTS (SELECT 1 FROM gift_networks WHERE digest=? AND at>?)`).get(userId, yesterday, network, yesterday);
    return q(`SELECT o.* FROM offers o WHERE o.active = 1 AND o.min_level <= ? AND (o.trigger = ? OR o.trigger = 'any')
      AND (? IS NULL OR o.id = ?)
      AND (o.expires_at IS NULL OR o.expires_at > ?)
      AND (o.redeem_by IS NULL OR o.redeem_by >= ?)
      AND (o.kind = 'coupon' OR ? = 1)
      AND NOT EXISTS (SELECT 1 FROM offer_grants g WHERE g.offer_id = o.id AND g.user_id = ?)
      AND (o.max_grants = 0 OR (SELECT COUNT(*) FROM offer_grants g WHERE g.offer_id = o.id) < o.max_grants)
      AND ((o.kind = 'coupon' AND o.code != '' AND NOT EXISTS (SELECT 1 FROM offer_codes p WHERE p.offer_id = o.id)
        AND NOT EXISTS (SELECT 1 FROM offer_codes p WHERE p.code = o.code COLLATE NOCASE)
        AND NOT EXISTS (SELECT 1 FROM reserved_gifts r WHERE r.code = o.code))
        OR EXISTS (SELECT 1 FROM offer_codes p WHERE p.offer_id = o.id AND ${available}))
      ORDER BY o.id LIMIT 1`).get(level, trigger, offerId, offerId, now, new Date(now).toISOString().slice(0, 10), Number(!!cardAllowed), userId);
  }

  function pickOffer(userId, characterId, level, trigger, network) {
    const o = eligible(userId, characterId, level, trigger, network);
    if (!o) return null;
    return {
      kind: 'offer',
      text: o.kind === 'gift_card' ? 'I got you a little something.' : 'Here, I saved you a code.',
      meta: { offerId: o.id, revision: o.revision, trigger, network: o.kind === 'gift_card' ? network : null },
    };
  }

  function grantOffer(selection, userId, matchId, characterId, level) {
    const { offerId, trigger, revision } = selection;
    if (!trigger || !revision) return null;
    return transact(db, () => {
      const o = eligible(userId, characterId, level, trigger, selection.network, offerId);
      if (!o || o.revision !== revision) return null;
      const at = Date.now();
      let code = o.code;
      if (hasPool(offerId)) {
        const free = q(`SELECT p.code FROM offer_codes p WHERE p.offer_id = ? AND ${available} ORDER BY p.rowid LIMIT 1`).get(offerId);
        if (!free) return null;
        code = free.code;
        q('UPDATE offer_codes SET user_id = ?, at = ? WHERE offer_id = ? AND code = ?').run(userId, at, offerId, code);
      }
      const details = { offerId, kind: o.kind, title: o.title, value: o.value, description: o.description, redeemBy: o.redeem_by };
      if (o.kind === 'gift_card') {
        q('INSERT INTO reserved_gifts VALUES (?)').run(code);
        q('INSERT OR REPLACE INTO gift_networks(digest, at) VALUES (?, ?)').run(selection.network, at);
      }
      q('INSERT INTO offer_grants (offer_id, user_id, match_id, character_id, at, code, details) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(offerId, userId, matchId, characterId, at, code, JSON.stringify(details));
      return { ...details, code };
    });
  }

  /** Notes that a user copied an offer's code; the first copy counts. */
  function markCopied(offerId, userId) {
    q('UPDATE offer_grants SET copied_at = ? WHERE offer_id = ? AND user_id = ? AND copied_at IS NULL').run(Date.now(), offerId, userId);
  }

  // --- sign-in -----------------------------------------------------------
  const SESSION_MS = 12 * 60 * 60 * 1000;
  const sessions = new Map(); // token -> expiry; signing out or a restart ends them
  const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const cookieToken = (req) => /(?:^|;\s*)wl_admin=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  const signedIn = (req) => {
    const t = cookieToken(req);
    if (!password || !t || !sessions.has(t)) return false;
    if (sessions.get(t) > Date.now()) return true;
    sessions.delete(t);
    return false;
  };
  // Failed sign-ins are counted per caller, so one caller cannot lock the others out. The caller's address comes
  // from a header it can forge, so a much larger total cap bounds guessing whatever the header says.
  const MAX_FAILS = 10, MAX_FAILS_TOTAL = 300;
  const attempts = new Map();
  // req.ip only reads X-Forwarded-For when TRUST_PROXY says a proxy sets it, so it cannot be forged directly.
  const caller = (req) => req.ip || req.socket.remoteAddress || '';

  app.get('/admin-api/session', (req, res) => res.json({ enabled: !!password, signedIn: signedIn(req) }));
  app.post('/admin-api/login', (req, res) => {
    if (!password) return res.status(503).json({ error: 'The admin dashboard is switched off: no admin password is set.' });
    const since = Date.now() - 10 * 60 * 1000;
    for (const [k, v] of attempts) if (!v.some((t) => t > since)) attempts.delete(k);
    const mine = (attempts.get(caller(req)) || []).filter((t) => t > since);
    let total = 0;
    for (const v of attempts.values()) total += v.filter((t) => t > since).length;
    if (mine.length >= MAX_FAILS || total >= MAX_FAILS_TOTAL) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    const given = crypto.createHash('sha256').update(typeof req.body?.password === 'string' ? req.body.password : '').digest('hex');
    if (!same(given, crypto.createHash('sha256').update(password).digest('hex'))) {
      attempts.set(caller(req), [...mine, Date.now()]);
      return res.status(401).json({ error: 'That password is not right.' });
    }
    const https = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, Date.now() + SESSION_MS);
    res.setHeader('Set-Cookie', `wl_admin=${token}; Path=/; Max-Age=${SESSION_MS / 1000}; HttpOnly; SameSite=Strict${https ? '; Secure' : ''}`);
    res.json({ ok: true });
  });
  app.post('/admin-api/logout', (req, res) => {
    sessions.delete(cookieToken(req));
    res.setHeader('Set-Cookie', 'wl_admin=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict');
    res.json({ ok: true });
  });
  app.use('/admin-api', (req, res, next) => (signedIn(req) ? next() : res.status(401).json({ error: 'Sign in first.' })));

  // --- overview ----------------------------------------------------------
  const count = (sql, ...args) => q(sql).get(...args).n;
  app.get('/admin-api/overview', (req, res) => {
    const day = Date.now() - 86400000;
    const per = new Map(q(`SELECT x.character_id AS id, COUNT(DISTINCT x.id) AS matches, COUNT(m.id) AS messages
      FROM matches x LEFT JOIN messages m ON m.match_id = x.id AND m.sender != 'system' GROUP BY x.character_id`).all().map((r) => [r.id, r]));
    res.json({
      users: count('SELECT COUNT(*) AS n FROM users WHERE name IS NOT NULL'),
      newUsers: count('SELECT COUNT(*) AS n FROM users WHERE name IS NOT NULL AND created_at > ?', day),
      aiRepliesToday: count('SELECT COUNT(*) AS n FROM ai_log WHERE at > ?', day),
      matches: count('SELECT COUNT(*) AS n FROM matches'),
      messages: count("SELECT COUNT(*) AS n FROM messages WHERE sender != 'system'"),
      messagesToday: count("SELECT COUNT(*) AS n FROM messages WHERE sender != 'system' AND created_at > ?", day),
      picturesToday: count('SELECT COUNT(*) AS n FROM picture_log WHERE at > ?', day),
      voiceMessages: count("SELECT COUNT(*) AS n FROM messages WHERE kind = 'voice'"),
      offersSent: count('SELECT COUNT(*) AS n FROM offer_grants'),
      offersCopied: count('SELECT COUNT(*) AS n FROM offer_grants WHERE copied_at IS NOT NULL'),
      openReports: count('SELECT COUNT(*) AS n FROM reports WHERE resolved = 0'),
      ai: { available: hasAi, on: !!getAi() },
      byCharacter: CHARACTERS.map((c) => ({ id: c.id, name: c.name, matches: per.get(c.id)?.matches || 0, messages: per.get(c.id)?.messages || 0 }))
        .sort((a, b) => b.messages - a.messages || b.matches - a.matches),
    });
  });

  // --- offers ------------------------------------------------------------
  function readOffer(body) {
    const text = str;
    const o = {
      kind: OFFER_KINDS.includes(body.kind) ? body.kind : 'coupon',
      title: text(body.title, 80), code: text(body.code, 60), value: text(body.value, 40), description: text(body.description, 300),
      trigger: OFFER_TRIGGERS.includes(body.trigger) ? body.trigger : 'any',
      min_level: Math.max(RULES.giftMinLevel, Math.min(LEVELS.length - 1, Math.floor(Number(body.minLevel)) || 0)),
      max_grants: Math.max(0, Math.floor(Number(body.maxGrants)) || 0),
      redeem_by: body.redeemBy || null,
      expires_at: body.expiresAt ? Number(body.expiresAt) || Date.parse(body.expiresAt) || null : null,
      active: body.active === false ? 0 : 1,
    };
    return o;
  }
  app.get('/admin-api/offers', (req, res) => res.json({ offers: q('SELECT * FROM offers ORDER BY id DESC').all().map(offerView), levels: LEVELS.filter((l) => l.level >= RULES.giftMinLevel) }));
  function saveOffer(req, res) {
    const id = req.params.id == null ? null : Number(req.params.id);
    const o = readOffer(req.body);
    if (o.redeem_by && (typeof o.redeem_by !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.redeem_by) ||
        !Number.isFinite(Date.parse(o.redeem_by)) || new Date(o.redeem_by).toISOString().slice(0, 10) !== o.redeem_by)) {
      return res.status(400).json({ error: 'Enter a valid redemption date.' });
    }
    const codes = parseCodes(req.body.codes);
    if (!o.title || codes.length > 5000 || codes.some((c) => c.length > 60) || str(req.body.code).length > 60) {
      return res.status(400).json({ error: 'Provide a title and up to 5,000 codes, each at most 60 characters.' });
    }
    const result = transact(db, () => {
      const existing = id == null ? null : q('SELECT * FROM offers WHERE id = ?').get(id);
      if (id != null && !existing) return { error: 'No such offer.', status: 404 };
      const pooled = codes.length || (existing && hasPool(id));
      if (o.kind === 'gift_card' && (!pooled || o.code)) {
        return { error: 'Gift cards require unique codes. Leave the shared code blank.' };
      }
      if (!pooled && !o.code) return { error: 'An offer needs a code.' };
      if (o.code && (inPool(o.code) || reserved(o.code))) return { error: 'A shared code cannot also be a single-use code.' };
      const additions = [];
      const seen = new Set();
      for (const code of codes) {
        if (existing && q('SELECT 1 FROM offer_codes WHERE offer_id = ? AND code = ? COLLATE NOCASE').get(id, code)) continue;
        const key = code.toLowerCase();
        if (seen.has(key) || key === o.code.toLowerCase() || inPool(code) || used(code) || reserved(code) ||
            q("SELECT 1 FROM offers WHERE code = ? COLLATE NOCASE AND code != ''").get(code)) {
          return { error: 'A code is already assigned, reserved or shared. Check the list and try again.' };
        }
        seen.add(key);
        additions.push(code);
      }
      const fields = [o.kind, o.title, o.code, o.value, o.description, o.trigger, o.min_level, o.max_grants, o.expires_at, o.redeem_by, o.active];
      let offerId = id;
      if (existing) {
        q(`UPDATE offers SET revision = revision + 1, kind = ?, title = ?, code = ?, value = ?, description = ?, trigger = ?, min_level = ?, max_grants = ?, expires_at = ?, redeem_by = ?, active = ?
          WHERE id = ?`).run(...fields, id);
      } else {
        offerId = Number(q(`INSERT INTO offers (kind, title, code, value, description, trigger, min_level, max_grants, expires_at, redeem_by, active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...fields, Date.now()).lastInsertRowid);
      }
      for (const code of additions) q('INSERT INTO offer_codes (offer_id, code) VALUES (?, ?)').run(offerId, code);
      return { offer: offerView(q('SELECT * FROM offers WHERE id = ?').get(offerId)) };
    });
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    res.json(result);
  }
  app.post('/admin-api/offers', saveOffer);
  app.put('/admin-api/offers/:id', saveOffer);
  app.delete('/admin-api/offers/:id', (req, res) => {
    // Codes already sent stay in those chats, and still count against the monthly gift limit.
    transact(db, () => {
      q('DELETE FROM offers WHERE id = ?').run(Number(req.params.id));
      q('DELETE FROM offer_codes WHERE offer_id = ? AND user_id IS NULL').run(Number(req.params.id));
    });
    res.json({ ok: true });
  });
  app.get('/admin-api/offers/:id/grants', (req, res) => {
    res.json({ grants: q(`SELECT g.at, g.code, g.copied_at AS copiedAt, u.name, COALESCE(g.character_id, x.character_id) AS characterId FROM offer_grants g LEFT JOIN users u ON u.id = g.user_id
      LEFT JOIN matches x ON x.id = g.match_id WHERE g.offer_id = ? ORDER BY g.at DESC LIMIT 200`).all(Number(req.params.id)) });
  });

  // --- users -------------------------------------------------------------
  app.get('/admin-api/users', (req, res) => {
    const search = str(req.query.q, 80).toLowerCase();
    const where = "u.name IS NOT NULL AND (?='' OR u.id=? OR instr(lower(u.name), ?) > 0)";
    const args = [search, search, search];
    const size = 50;
    const total = q(`SELECT count(*) n FROM users u WHERE ${where}`).get(...args).n;
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.min(pages, Math.max(1, Math.floor(Number(req.query.page)) || 1));
    res.json({ total, page, pages, users: q(`SELECT u.id, u.name, u.age_hold AS ageHold, u.gems, u.energy, u.created_at AS createdAt,
      (SELECT COUNT(*) FROM matches m WHERE m.user_id = u.id) AS matches,
      (SELECT COUNT(*) FROM messages g JOIN matches m ON m.id = g.match_id WHERE m.user_id = u.id AND g.sender = 'user') AS sent,
      (SELECT COUNT(*) FROM offer_grants o WHERE o.user_id = u.id) AS offers
      FROM users u WHERE ${where} ORDER BY u.created_at DESC, u.id LIMIT ? OFFSET ?`).all(...args, size, (page - 1) * size) });
  });
  app.post('/admin-api/users/:id/confirm-adult', (req, res) => {
    if (req.body.verified !== true) return res.status(400).json({ error: 'Verify adult status first.' });
    const result = q('UPDATE users SET age_hold=0, ai_epoch=ai_epoch+1 WHERE id=? AND age_hold=1').run(req.params.id);
    if (!result.changes) return res.status(409).json({ error: 'No active age hold.' });
    res.json({ ok: true });
  });
  app.post('/admin-api/users/:id/grant', (req, res) => {
    const gems = Math.max(-100000, Math.min(100000, Math.floor(Number(req.body?.gems)) || 0));
    const r = q('UPDATE users SET gems = MAX(0, gems + ?), energy = CASE WHEN ? THEN ? ELSE energy END WHERE id = ?').run(
      gems, req.body?.refill ? 1 : 0, RULES.maxEnergy, req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'No such user.' });
    res.json({ ok: true });
  });
  app.delete('/admin-api/users/:id', (req, res) => {
    // The same as when they delete their own data: offers and pictures they already had still count against the caps.
    deleteUser(db, req.params.id);
    res.json({ ok: true });
  });

  // --- characters and settings -------------------------------------------
  const characterView = (c) => ({ id: c.id, name: c.name, age: c.age, photo: publicCharacter(c).photos[0]?.replace('.webp', '-s.webp') || null, look: c.look, hidden: !!c.hidden, ...Object.fromEntries(CHARACTER_FIELDS.map((f) => [f, c[f]])) });
  app.get('/admin-api/characters', (req, res) => res.json({ characters: CHARACTERS.map(characterView) }));
  app.put('/admin-api/characters/:id', (req, res) => {
    const c = CHARACTERS.find((x) => x.id === req.params.id);
    if (!c) return res.status(404).json({ error: 'No such character.' });
    const saved = setting('characters', {});
    const fields = {};
    for (const f of CHARACTER_FIELDS) {
      const v = str(req.body?.[f], 600);
      if (v && v !== DEFAULT_CHARACTERS[c.id][f]) fields[f] = v;
    }
    saved[c.id] = { fields, hidden: !!req.body?.hidden };
    save('characters', saved);
    applyCharacters();
    res.json({ character: characterView(c) });
  });

  const settingsView = () => ({
    rules: Object.fromEntries(Object.keys(EDITABLE).map((k) => [k, RULES[k]])),
    defaults: Object.fromEntries(Object.keys(EDITABLE).map((k) => [k, defaults[k]])),
    ai: { available: hasAi, on: !!getAi() },
  });
  app.get('/admin-api/settings', (req, res) => res.json(settingsView()));
  app.put('/admin-api/settings', (req, res) => {
    const rules = setting('rules', {});
    for (const [k, min] of Object.entries(EDITABLE)) {
      if (req.body?.rules?.[k] == null) continue;
      const v = Math.floor(Number(req.body.rules[k]));
      if (!Number.isFinite(v) || v < min || v > 1e9) return res.status(400).json({ error: `${k} must be a whole number of at least ${min}.` });
      if (k === 'giftMinLevel' && v >= LEVELS.length) return res.status(400).json({ error: 'Choose an existing relationship level.' });
      if (v === defaults[k]) delete rules[k]; else rules[k] = v;
    }
    save('rules', rules);
    applyRules();
    if (typeof req.body?.aiOn === 'boolean') { save('aiOff', !req.body.aiOn); setAi(req.body.aiOn); }
    res.json(settingsView());
  });

  return { pickOffer, grantOffer, markCopied, giftNetwork };
}

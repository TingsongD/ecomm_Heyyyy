// Small pure helpers shared by the app, kept apart so they can be tested without a browser.

/** Which chats show "typing…", from the server's list of matches. */
export const typingOf = (matches) => Object.fromEntries(matches.filter((m) => m.replying).map((m) => [m.id, true]));

/** What the app calls a character. */
export const callName = (c) => c.callName || c.name.split(' ')[0];

/**
 * Closes whatever sits on top for Android's Back button: the full-screen picture first, then a dialog, then the open menu.
 * Returns false when nothing was open, so Back can go back a page instead.
 */
export function closeTopLayer(doc) {
  const viewer = doc.querySelector('.viewer-close');
  if (viewer) { viewer.click(); return true; }
  const dialog = doc.querySelector('.overlay');
  if (dialog) { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }
  const menu = doc.querySelector('.more-toggle[aria-expanded="true"]');
  if (menu) { menu.click(); return true; }
  return false;
}

/** The server's wallet with its times moved to this device's clock. */
export function localWallet(w, now) {
  if (!w.now) return w;
  const off = now - w.now;
  return { ...w, now: undefined, nextEnergyAt: w.nextEnergyAt && w.nextEnergyAt + off, nextClaimAt: w.nextClaimAt && w.nextClaimAt + off };
}

/** The wallet as it is at `now`: energy that has come back and a new day's gems are added here, without asking the server. */
export function walletAt(w, regenMs, now) {
  let out = w;
  if (w.nextEnergyAt && now >= w.nextEnergyAt) {
    const gained = 1 + Math.floor((now - w.nextEnergyAt) / regenMs);
    const energy = Math.min(w.maxEnergy, w.energy + gained);
    out = { ...out, energy, nextEnergyAt: energy >= w.maxEnergy ? null : w.nextEnergyAt + gained * regenMs };
  }
  if (w.nextClaimAt && now >= w.nextClaimAt) out = { ...out, canClaim: true, nextClaimAt: w.nextClaimAt + 86400000 };
  return out;
}
/** When `walletAt` will next change, or Infinity. */
export const walletChangesAt = (w) => Math.min(w.nextEnergyAt || Infinity, w.nextClaimAt || Infinity);

const latest = (a, b) => (b.last?.at || 0) - (a.last?.at || 0);
const joined = (old, m) => (old ? { ...old, ...m, character: { ...old.character, ...m.character } } : m);

/** Puts one match into the list, keeping details the list already had. */
export const withMatch = (list, match) => [joined(list.find((m) => m.id === match.id), match), ...list.filter((m) => m.id !== match.id)].sort(latest);

/** The server's list, which is short on detail, over what the app already knows. */
export function withMatches(old, list) {
  const known = new Map(old.map((m) => [m.id, m]));
  return list.map((m) => joined(known.get(m.id), m));
}

/** Adds messages that arrived, replacing any already there. */
export const addMessages = (list, more) => {
  if (!more.length) return list;
  const ids = new Set(more.map((m) => m.id));
  const merged = [...list.filter((m) => !ids.has(m.id)), ...more];
  // A fast reply can arrive over the stream before the HTTP receipt for the send.
  if (list.length && more[0].id < list.at(-1).id) merged.sort((a, b) => a.id - b.id);
  return merged;
};

/**
 * The newest page of a chat over what is on screen. Older messages already loaded stay, unless so much arrived
 * meanwhile that there would be a hole between the two. Returns { messages, more }.
 */
export function withLatest(old, page, oldMore) {
  if (!page.messages.length && old.length) return { messages: old, more: oldMore };
  const at = old.findIndex((m) => m.id === page.messages[0]?.id);
  const live = old.filter((m) => m.id > page.messages.at(-1)?.id);
  const prefix = at > 0 ? old.slice(0, at) : [];
  return { messages: [...prefix, ...page.messages, ...live], more: at > 0 ? oldMore : !!page.more };
}

// A gift, level note or date follow-up may arrive after the pending prompt.
export function unansweredChoices(messages) {
  const last = messages.findLast((m) => m.sender === 'user' || (m.sender === 'character' && m.meta?.choices));
  return last?.sender === 'character' ? last.meta.choices : null;
}

/** One block of an event stream, or null when it carries no data. */
export function parseEvent(block) {
  let type = 'message';
  const data = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) type = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
  }
  return data.length ? { type, data: data.join('\n') } : null;
}

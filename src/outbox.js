// Keep an independent identity and original consent snapshot for each unresolved
// send. Never put raw photos or voice recordings in browser storage.
export const messageId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');

export function readQueue(stored) {
  if (stored == null) return null;
  try {
    const value = JSON.parse(stored);
    if (value?.version === 1 && typeof value.text === 'string') {
      return { version: 1, text: value.text, aiEpoch: Number.isSafeInteger(value.aiEpoch) ? value.aiEpoch : null };
    }
  } catch { /* earlier clients stored plain text */ }
  return { text: stored, aiEpoch: null, version: 1 };
}

export function outbox(storage, matchId) {
  const key = `wl-outbox-${matchId}`;
  const list = () => JSON.parse(storage.getItem(key) || '[]');
  const write = (items) => items.length ? storage.setItem(key, JSON.stringify(items)) : storage.removeItem(key);
  const forget = (id) => write(list().filter((item) => item.requestId !== id));
  async function prepare({ text, choiceId, image, voice, aiEpoch }) {
    const media = image || voice;
    let attachment = null;
    if (media) {
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(media));
      attachment = Array.from(new Uint8Array(bytes)).join('.');
    }
    const signature = JSON.stringify([text, choiceId, attachment]);
    const items = list();
    const found = items.find((item) => item.signature === signature);
    if (found) return found;
    const next = { signature, requestId: messageId(), aiEpoch, media: !!media };
    if (text != null) next.text = text;
    if (choiceId != null) next.choiceId = choiceId;
    write([...items, next]);
    return next;
  }
  return { list, prepare, forget };
}

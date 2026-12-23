import { isNative, API_BASE, authHeaders } from './native.js';
import { parseEvent } from './state.js';

// The server sends something at least every 20 seconds. After this long in silence the connection is dead, whatever
// the browser says: a phone that moved from Wi-Fi to mobile data can otherwise wait on it for many minutes.
const SILENCE = 50000;
const FIRST_RETRY = 1000;
const LAST_RETRY = 30000;

/**
 * Live events from the server. The website uses EventSource with its cookie; the apps cannot set a header on an
 * EventSource, so they read the same stream with fetch. Either way it reconnects by itself, waiting longer each time
 * so a phone without signal does not drain its battery, and fires `open` on each connection so the app can catch up
 * on what it missed. Returns addEventListener, close, retry (try again now) and an `open` flag.
 */
export function openEvents() {
  const handlers = new Map();
  let open = false;
  let closed = false;
  let wait = FIRST_RETRY;
  let timer = null;
  let silence = null;
  let drop = () => {}; // ends the current connection

  const fire = (type, data) => (handlers.get(type) || []).forEach((f) => f({ data }));
  const alive = () => { clearTimeout(silence); silence = setTimeout(() => lost(), SILENCE); };
  const up = () => { open = true; wait = FIRST_RETRY; alive(); fire('open'); };
  const lost = () => {
    if (closed) return;
    open = false;
    clearTimeout(silence);
    clearTimeout(timer);
    drop();
    drop = () => {};
    timer = setTimeout(connect, wait * (0.75 + Math.random() / 2));
    wait = Math.min(LAST_RETRY, wait * 2);
  };
  const connect = () => {
    clearTimeout(timer);
    timer = null;
    if (closed) return;
    alive();
    drop = isNative ? readStream(up, alive, fire, lost) : readSource(up, alive, fire, lost, handlers);
  };
  const retry = () => {
    if (closed || open) return;
    wait = FIRST_RETRY;
    drop();
    connect();
  };
  // Handlers are added right after this returns, so the first connection starts once they are in place.
  timer = setTimeout(connect, 0);
  window.addEventListener('online', retry);
  return {
    addEventListener: (t, f) => handlers.set(t, [...(handlers.get(t) || []), f]),
    close: () => {
      closed = true;
      open = false;
      clearTimeout(timer);
      clearTimeout(silence);
      window.removeEventListener('online', retry);
      drop();
    },
    retry,
    get open() { return open; },
  };
}

/** The website's stream. EventSource gives up for good after an error page (a deploy, a proxy), so it is replaced, not trusted. */
function readSource(up, alive, fire, lost, handlers) {
  const es = new EventSource('/api/events');
  es.onopen = up;
  es.onerror = () => lost();
  es.addEventListener('ping', alive);
  for (const type of handlers.keys()) if (type !== 'open') es.addEventListener(type, (e) => { alive(); fire(type, e.data); });
  return () => { es.onerror = null; es.close(); };
}

/** The apps' stream, read with fetch so the sign-in header can go with it. */
function readStream(up, alive, fire, lost) {
  const ctl = new AbortController();
  (async () => {
    const res = await fetch(`${API_BASE}/api/events`, { headers: { Accept: 'text/event-stream', ...authHeaders() }, signal: ctl.signal });
    if (!res.ok || !res.body) throw new Error(String(res.status));
    up();
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      alive();
      buf += value;
      const blocks = buf.split('\n\n');
      buf = blocks.pop();
      for (const block of blocks) {
        const e = parseEvent(block);
        if (e) fire(e.type, e.data);
      }
    }
  })().catch(() => {}).finally(() => { if (!ctl.signal.aborted) lost(); });
  return () => ctl.abort();
}

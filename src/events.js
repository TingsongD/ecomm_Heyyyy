import { isNative, API_BASE, authHeaders } from './native.js';

/**
 * Live events from the server. The website uses EventSource with its cookie; the apps cannot set a header on an
 * EventSource, so they read the same stream with fetch. Both have addEventListener, close and an `open` flag.
 */
export function openEvents() {
  if (!isNative) {
    const es = new EventSource('/api/events');
    return { addEventListener: (t, f) => es.addEventListener(t, f), close: () => es.close(), get open() { return es.readyState === EventSource.OPEN; } };
  }
  const handlers = new Map();
  let open = false;
  let closed = false;
  let ctl = null;
  let retry = 2000;
  const fire = (type, data) => (handlers.get(type) || []).forEach((f) => f({ data }));
  const run = async () => {
    while (!closed) {
      ctl = new AbortController();
      try {
        const res = await fetch(`${API_BASE}/api/events`, { headers: { Accept: 'text/event-stream', ...authHeaders() }, signal: ctl.signal });
        if (!res.ok || !res.body) throw new Error(String(res.status));
        open = true;
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          let cut;
          while ((cut = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, cut);
            buf = buf.slice(cut + 2);
            let type = 'message';
            const data = [];
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) type = line.slice(6).trim();
              else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
              else if (line.startsWith('retry:')) retry = Number(line.slice(6)) || retry;
            }
            if (data.length) fire(type, data.join('\n'));
          }
        }
      } catch { /* dropped or aborted: try again below */ }
      open = false;
      if (!closed) await new Promise((r) => setTimeout(r, retry));
    }
  };
  run();
  return {
    addEventListener: (t, f) => handlers.set(t, [...(handlers.get(t) || []), f]),
    close: () => { closed = true; ctl?.abort(); },
    get open() { return open; },
  };
}

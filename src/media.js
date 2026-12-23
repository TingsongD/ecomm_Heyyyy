import { useEffect, useState } from 'react';
import { isNative, API_BASE, authHeaders } from './native.js';
import { mediaPath } from './api.js';

/** A portrait's address. The apps load portraits from the server, so new ones appear without an app update or a bigger app. */
export const photoUrl = (path, small = false) => `${API_BASE}${small ? path.replace('.webp', '-s.webp') : path}`;

/**
 * The src for a stored picture or voice message. The website loads it straight from the server with its cookie.
 * The apps fetch it with their sign-in header and show it from memory.
 */
export function useMedia(id) {
  const [src, setSrc] = useState(isNative ? null : mediaPath(id));
  useEffect(() => {
    if (!isNative || !id) return undefined;
    let url = null;
    let live = true;
    fetch(mediaPath(id), { headers: authHeaders() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (b && live) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [id]);
  return src;
}

// One full-screen picture viewer for the whole app, so the apps never leave for a browser tab.
const listeners = new Set();
export const onView = (f) => { listeners.add(f); return () => listeners.delete(f); };
export function viewPicture(e, src, alt) {
  if (!isNative) return; // the website opens a new tab as before
  e.preventDefault();
  if (src) listeners.forEach((f) => f({ src, alt }));
}

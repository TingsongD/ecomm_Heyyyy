import { useEffect, useState, useSyncExternalStore } from 'react';

/** Whether a CSS media query matches, kept up to date. */
export function useQuery(query) {
  return useSyncExternalStore((cb) => {
    const m = window.matchMedia(query);
    m.addEventListener('change', cb);
    return () => m.removeEventListener('change', cb);
  }, () => window.matchMedia(query).matches);
}

/** Draws the component again once a second, but not while the page is hidden, where it would only use battery. */
export function useSeconds() {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) tick((n) => n + 1); }, 1000);
    return () => clearInterval(t);
  }, []);
}

/** A mouse or trackpad, rather than a finger. On phones, putting the cursor in a box also opens the keyboard over the chat. */
export const hasMouse = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

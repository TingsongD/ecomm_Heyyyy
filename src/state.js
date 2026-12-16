// Small pure helpers shared by the app, kept apart so they can be tested without a browser.

/** Which chats show "typing…", from the server's list of matches. */
export const typingOf = (matches) => Object.fromEntries(matches.filter((m) => m.replying).map((m) => [m.id, true]));

/**
 * Closes whatever sits on top for Android's Back button: the full-screen picture first, then a dialog.
 * Returns false when nothing was open, so Back can go back a page instead.
 */
export function closeTopLayer(doc) {
  const viewer = doc.querySelector('.viewer-close');
  if (viewer) { viewer.click(); return true; }
  const dialog = doc.querySelector('.overlay');
  if (dialog) { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }
  return false;
}

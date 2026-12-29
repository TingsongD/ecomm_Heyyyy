import { API_BASE, authHeaders, saveToken } from './native.js';

// Long enough for a slow phone connection, short enough that nobody stares at a frozen screen.
const TIMEOUT = 15000;
export const UPLOAD_TIMEOUT = 60000;

export async function api(path, body, method, { timeout = TIMEOUT } = {}) {
  let res;
  let data;
  try {
    res = await fetch(`${API_BASE}/api${path}`, {
      method: method || (body !== undefined ? 'POST' : 'GET'),
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...authHeaders() },
      credentials: 'same-origin',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout?.(timeout),
    });
    // Save new or rotated app credentials before making the next request.
    const token = res.headers.get('X-WL-Token');
    if (token) await saveToken(token);
    data = await res.json().catch((e) => { if (e.name === 'TimeoutError') throw e; return {}; });
  } catch (e) {
    throw Object.assign(new Error(e.name === 'TimeoutError'
      ? 'Wavelength is taking too long to answer. Try again in a moment.'
      : 'Could not reach Wavelength. Check your connection and try again.'), { offline: true });
  }
  if ((res.status === 401 || res.status === 409 || data?.ageHold) && path !== '/me' && path !== '/profile') {
    window.dispatchEvent(new Event('wl-refresh'));
  }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status, refused: typeof data?.error === 'string' });
  return data;
}

/** The address of a picture or voice message the server keeps. */
export const mediaPath = (id) => `${API_BASE}/api/media/${id}`;

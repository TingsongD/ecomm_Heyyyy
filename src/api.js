import { API_BASE, authHeaders, saveToken } from './native.js';

export async function api(path, body, method) {
  let res;
  try {
    res = await fetch(`${API_BASE}/api${path}`, {
      method: method || (body !== undefined ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      credentials: 'same-origin',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Could not reach Wavelength. Check your connection and try again.');
  }
  // The apps keep the id the server gives a new person, and send it back on every call.
  const token = res.headers.get('X-WL-Token');
  if (token) await saveToken(token);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

/** The address of a picture or voice message the server keeps. */
export const mediaPath = (id) => `${API_BASE}/api/media/${id}`;

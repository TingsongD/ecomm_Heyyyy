// Long enough for a slow phone connection, short enough that nobody stares at a frozen screen.
export const TIMEOUT = 15000;
export const UPLOAD_TIMEOUT = 60000;

export function classifyStartupError(e) {
  if (e?.persistenceError) return 'storage';
  if (e?.status === 401) return 'expired';
  return true;
}

export function shouldAutoRetryOnline(offlineState) {
  return offlineState === true || offlineState === 'expired';
}

export function createStartController() {
  let inFlight = false;
  let storageLocked = false;
  return {
    run(fn, onError) {
      if (inFlight || storageLocked) return false;
      inFlight = true;
      return Promise.resolve()
        .then(fn)
        .catch((e) => {
          if (e?.persistenceError) storageLocked = true;
          if (onError) onError(e);
        })
        .finally(() => {
          inFlight = false;
        });
    },
    isInFlight: () => inFlight,
    isStorageLocked: () => storageLocked,
  };
}

export function createApi({
  apiBase = '',
  getAuthHeaders = () => ({}),
  persistToken = async () => {},
  fetchImpl = (...args) => fetch(...args),
  dispatchRefresh = () => window.dispatchEvent(new Event('wl-refresh')),
} = {}) {
  return async function api(path, body, method, { timeout = TIMEOUT } = {}) {
    let res;
    let token;
    let data;
    try {
      res = await fetchImpl(`${apiBase}/api${path}`, {
        method: method || (body !== undefined ? 'POST' : 'GET'),
        headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...getAuthHeaders() },
        credentials: 'same-origin',
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout?.(timeout),
      });
      token = res.headers.get('X-WL-Token');
    } catch (e) {
      throw Object.assign(new Error(e.name === 'TimeoutError'
        ? 'Wavelength is taking too long to answer. Try again in a moment.'
        : 'Could not reach Wavelength. Check your connection and try again.'), { offline: true });
    }
    // Save new or rotated app credentials before making the next request.
    if (token) {
      try {
        await persistToken(token);
      } catch {
        throw Object.assign(new Error('Sign-in could not be saved on this device.'), {
          persistenceError: true,
          offline: false,
        });
      }
    }
    try {
      data = await res.json().catch((e) => { if (e.name === 'TimeoutError') throw e; return {}; });
    } catch (e) {
      throw Object.assign(new Error(e.name === 'TimeoutError'
        ? 'Wavelength is taking too long to answer. Try again in a moment.'
        : 'Could not reach Wavelength. Check your connection and try again.'), { offline: true });
    }
    if ((res.status === 401 || res.status === 409 || data?.ageHold) && path !== '/me' && path !== '/profile') {
      dispatchRefresh();
    }
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status, refused: typeof data?.error === 'string' });
    return data;
  };
}

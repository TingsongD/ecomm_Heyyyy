// Test clients keep the same session and consent snapshot as the app.
// Pass raw requests in tests of missing or stale client fields.
export function playerClient(raw) {
  let me;
  return async (method, path, body, ...args) => {
    if (path === '/api/onboarding' && body && typeof body === 'object') {
      if (!me) me = (await raw('GET', '/api/me')).body.me;
      body = { adult: true, termsVersion: me?.termsVersion, ...body };
      if (!me?.aiAvailable) body.aiOk = false;
    }
    if (path === '/api/me' && method === 'DELETE') body = { playerId: me?.playerId, ...body };
    if (body && typeof body === 'object' && (path === '/api/onboarding' || path === '/api/settings' || path.endsWith('/send'))) {
      body = { aiEpoch: me?.aiEpoch, provider: me?.provider, ...body };
    }
    const response = await raw(method, path, body, ...args);
    if (response.body?.me) me = response.body.me;
    return response;
  };
}

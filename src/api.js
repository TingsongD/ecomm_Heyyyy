import { API_BASE, authHeaders, saveToken } from './native.js';
import { createApi, UPLOAD_TIMEOUT } from './api-client.js';

export { UPLOAD_TIMEOUT };

export const api = createApi({
  apiBase: API_BASE,
  getAuthHeaders: authHeaders,
  persistToken: saveToken,
});

/** The address of a picture or voice message the server keeps. */
export const mediaPath = (id) => `${API_BASE}/api/media/${id}`;

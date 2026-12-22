// Small helpers for answering requests: safe reading of what was sent, and clear errors.

/** Text from a request body. Anything that is not text or a number counts as empty, so an odd body cannot throw. */
export const str = (v, max = Infinity) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');

/** Wraps an async route so an error becomes a 500 instead of stopping the server. */
export const safely = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

/** The last handler: every failure is answered as JSON the app can show, and only real faults are logged. */
export function jsonErrors(err, req, res, next) {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(`${req.method} ${req.path} failed:`, err);
  const error = status === 413 ? 'That is too large to send.'
    : status < 500 ? 'That request could not be read.'
      : 'Something went wrong on our side. Try again.';
  res.status(status).json({ error });
}

import { readFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';

function origin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || ![url.origin, url.origin + '/'].includes(value) ||
      !url.hostname.includes('.') || isIP(url.hostname) || url.hostname.endsWith('.') ||
      /(^|\.)(localhost|internal|invalid|local|test|example|lan|home|example\.(com|net|org))$/.test(url.hostname)) {
    throw new Error('Use the public HTTPS origin of your deployed Wavelength API.');
  }
  return url.origin;
}

export async function checkRelease(env, request = fetch) {
  if (!env.VITE_API_BASE?.trim()) {
    throw new Error('Set VITE_API_BASE to the public HTTPS origin of your deployed Wavelength API.');
  }
  if (!env.RELEASE_API_ORIGIN?.trim()) {
    throw new Error('Set RELEASE_API_ORIGIN to the approved public HTTPS origin of your deployed Wavelength API.');
  }
  const base = origin(env.VITE_API_BASE);
  if (base !== origin(env.RELEASE_API_ORIGIN)) {
    throw new Error('API_BASE must match the approved RELEASE_API_ORIGIN.');
  }
  for (const page of ['terms', 'privacy']) {
    const content = await readFile(new URL('../public/' + page + '.html', import.meta.url), 'utf8');
    if (/\[[A-Z ]+\]/.test(content) || !content.includes('mailto:') || !content.includes('Effective ')) {
      throw new Error('Complete the ' + page + ' notice before signing.');
    }
  }
  const res = await request(base + '/healthz', { signal: AbortSignal.timeout(10000), redirect: 'error' });
  if (!res.ok || res.headers.get('x-wavelength-service') !== 'api-v1' || (await res.json()).ok !== true) {
    throw new Error('The approved origin did not return the expected Wavelength API health check.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await checkRelease(process.env);

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Asks the browser for the two fonts every screen starts with while the page is still loading, so text does not jump. */
const preloadFonts = {
  name: 'preload-fonts',
  transformIndexHtml: {
    order: 'post',
    handler: (html, { bundle }) => Object.keys(bundle || {})
      .filter((f) => /(dm-sans-latin-400|outfit-latin-600)-normal.*\.woff2$/.test(f))
      .map((f) => ({ tag: 'link', attrs: { rel: 'preload', href: `/${f}`, as: 'font', type: 'font/woff2', crossorigin: '' }, injectTo: 'head' })),
  },
};

/** The apps load portraits from the server, so 200 characters' worth of pictures never end up inside the download. */
const leaveOutPortraits = {
  name: 'leave-out-portraits',
  apply: 'build',
  async closeBundle() {
    const { rm } = await import('node:fs/promises');
    await rm(new URL('./dist/people', import.meta.url), { recursive: true, force: true });
  },
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), preloadFonts, ...(mode === 'app' ? [leaveOutPortraits] : [])],
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000', '/admin-api': 'http://localhost:3000' } },
}));

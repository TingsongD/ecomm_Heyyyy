import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import config from '../vite.config.js';

test('only app builds require a nonblank VITE_API_BASE', (t) => {
  const envDir = mkdtempSync(join(tmpdir(), 'wl-vite-test-'));
  const original = process.env.VITE_API_BASE;
  t.mock.method(process, 'cwd', () => envDir);
  t.after(() => {
    if (original === undefined) delete process.env.VITE_API_BASE;
    else process.env.VITE_API_BASE = original;
    rmSync(envDir, { recursive: true, force: true });
  });

  const appBuild = { command: 'build', mode: 'app' };
  for (const value of [undefined, '', ' \t ']) {
    if (value === undefined) delete process.env.VITE_API_BASE;
    else process.env.VITE_API_BASE = value;
    assert.throws(() => config(appBuild), /Set VITE_API_BASE to the Wavelength API URL/);
    assert.doesNotThrow(() => config({ command: 'build', mode: 'production' }));
    assert.doesNotThrow(() => config({ command: 'serve', mode: 'app' }));
  }

  process.env.VITE_API_BASE = 'http://localhost:3000';
  assert.doesNotThrow(() => config(appBuild));
  delete process.env.VITE_API_BASE;
  writeFileSync(join(envDir, '.env.app'), 'VITE_API_BASE=https://wavelength.fixture.org\n');
  assert.doesNotThrow(() => config(appBuild));
});

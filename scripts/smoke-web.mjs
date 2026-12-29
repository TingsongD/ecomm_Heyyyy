// Opens the running website in a real browser, on a phone-sized and a computer-sized screen, and does what a new player
// does: sign up, like someone, chat, reload, lose the connection and get it back. Fails on any page error.
// Usage: node scripts/smoke-web.mjs [address] [folder for pictures]   (needs Google Chrome on the machine)
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const base = process.argv[2] || 'http://localhost:3000';
const out = process.argv[3] || 'web-smoke';
fs.mkdirSync(out, { recursive: true });

const SCREENS = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  computer: { viewport: { width: 1280, height: 800 } },
};
const problems = [];
const notes = [];
const browser = await chromium.launch({ channel: 'chrome' });

for (const [name, screen] of Object.entries(SCREENS)) {
  const context = await browser.newContext(screen);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  let online = true;
  const wrong = (what) => { if (online) problems.push(`${name}: ${what}`); };
  page.on('pageerror', (e) => wrong(e.message));
  page.on('console', (m) => { if (m.type() === 'error') wrong(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) wrong(`${r.status()} ${r.url()}`); });
  const shot = (what) => page.screenshot({ path: path.join(out, `${name}-${what}.png`) });
  /** Takes a picture of a screen and checks what a picture is usually looked at for. */
  const look = async (what) => {
    await shot(what);
    const seen = await page.evaluate((phone) => {
      const shown = [...document.querySelectorAll('body *')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('svg, .behind, .leaving'));
      const say = (e) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/).join('.')}` : ''} "${(e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30)}"`;
      const inView = (b) => b.width && b.height && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth;
      const over = shown.filter((e) => { const b = e.getBoundingClientRect(); return inView(b) && b.right > innerWidth + 1 && !e.closest('.match-list, .side'); });
      const images = shown.filter((e) => e.tagName === 'IMG' && e.complete && !e.naturalWidth);
      const cut = shown.filter((e) => /^(BUTTON|H1|H2|H3)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible' && getComputedStyle(e).textOverflow !== 'ellipsis');
      const small = !phone ? [] : shown.filter((e) => /^(BUTTON|INPUT|TEXTAREA|SUMMARY)$/.test(e.tagName) && e.type !== 'checkbox' && !e.disabled).filter((e) => { const b = e.getBoundingClientRect(); return inView(b) && (b.height < 36 || b.width < 36); });
      return { over: over.map(say), images: images.map(say), cut: cut.map(say), small: small.map(say) };
    }, name === 'phone');
    for (const [kind, words] of [['over', 'hangs over the edge'], ['images', 'is a picture that did not load'], ['cut', 'is cut off']]) {
      for (const e of seen[kind].slice(0, 3)) problems.push(`${name} ${what}: ${e} ${words}`);
    }
    if (seen.small.length) notes.push(`${name} ${what}: smaller than a fingertip: ${[...new Set(seen.small)].slice(0, 6).join(', ')}`);
  };
  try {
    await page.goto(base);
    await page.getByLabel("what's your name").waitFor();
    const [paint, bytes] = await page.evaluate(async () => {
      await document.fonts.ready;
      const all = [...performance.getEntriesByType('resource'), ...performance.getEntriesByType('navigation')];
      return [Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0), all.reduce((n, r) => n + r.transferSize, 0)];
    });
    notes.push(`${name}: first paint ${paint} ms, ${Math.round(bytes / 1024)} KB downloaded`);
    await look('1-welcome');
    const support = async () => {
      await page.locator('.help-link').last().click();
      const dialog = page.getByRole('dialog', { name: 'Crisis support' });
      await dialog.getByText(/988/).waitFor();
      await dialog.getByRole('button', { name: 'Close' }).click();
    };
    await support();
    await page.getByLabel("what's your name").fill('Ada');
    await page.getByRole('button', { name: 'music', exact: true }).click();
    await page.getByRole('button', { name: 'Scripted replies only' }).click();
    await page.getByRole('checkbox', { name: /18 or older/ }).check();
    await page.getByRole('button', { name: "Let's go" }).click();

    const like = page.getByRole('button', { name: /^Like / });
    await like.waitFor();
    await page.waitForTimeout(600);
    await look('2-discover');
    // Pass on one by dragging the card, then like the next.
    const card = page.locator('article.card');
    const first = await card.locator('h2').textContent();
    const box = await card.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 160, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction((n) => document.querySelector('article.card h2')?.textContent !== n, first);
    await like.click();
    await page.getByRole('button', { name: 'Say hi' }).click();

    const theirs = page.locator('.msg.character .bubble:not(.dots)');
    await theirs.first().waitFor();
    await page.getByRole('textbox').fill('hello there, how is your evening?');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.msg.character .bubble:not(.dots)').length > 1);
    await look('3-chat');
    if (await page.getByRole('button', { name: 'Record a voice message' }).isEnabled()) wrong('Recording enabled in scripted mode');

    // Nothing hangs over the edge of the screen, and the message box is on it.
    const layout = await page.evaluate(() => {
      const c = document.querySelector('.composer').getBoundingClientRect();
      return { wide: document.documentElement.scrollWidth - innerWidth, below: Math.round(c.bottom - innerHeight) };
    });
    if (layout.wide > 0 || layout.below > 1) problems.push(`${name}: the chat does not fit the screen ${JSON.stringify(layout)}`);

    // The connection drops and comes back.
    await page.waitForFunction(() => !document.querySelector('.dots'));
    online = false;
    await context.setOffline(true);
    await support();
    await page.getByRole('textbox').fill('are you still there?');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByText('Could not reach Wavelength').waitFor();
    if ((await page.getByRole('textbox').inputValue()) !== 'are you still there?') problems.push(`${name}: an unsent message was lost`);
    await context.setOffline(false);
    await page.waitForTimeout(500);
    online = true;
    const before = await theirs.count();
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.waitForFunction((n) => document.querySelectorAll('.msg.character .bubble:not(.dots)').length > n, before);

    // On a wide screen the profile is always there, beside the chat.
    const profile = page.getByRole('button', { name: 'Profile', exact: true });
    if (await profile.isVisible()) await profile.click();
    await page.waitForTimeout(500);
    await look('4-profile');
    await page.reload();
    await theirs.first().waitFor();
    if (name === 'phone') {
      // The menu with energy, gems and settings.
      const close = page.locator('.profile-close');
      if (await close.isVisible()) await close.click();
      await page.getByRole('button', { name: /Open menu$/ }).click();
      await page.waitForTimeout(400);
      await look('5-menu');
    }
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('heading', { name: 'AI replies' }).waitFor();
    await look('6-settings');
  } catch (e) {
    problems.push(`${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`);
    await shot('stopped-here').catch(() => {});
  }
  await context.close();
}
await browser.close();
for (const n of notes) console.log(`::notice::${n}`);
for (const p of new Set(problems)) console.log(`::error::${p}`);
process.exit(problems.length ? 1 : 0);

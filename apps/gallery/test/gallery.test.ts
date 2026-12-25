/** Checks the built site in a real browser. Run `npm run build -w apps/gallery` first. */
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { Browser, BrowserContextOptions, Page } from 'playwright-core';
import sharp from 'sharp';
import { project, quadrants, QUADRANTS, raster, repo } from '../../../tests/helpers.ts';
import { serve } from '../../../tests/static-server.ts';
import { launch } from '../../../packages/live/src/browser.ts';

const dist = path.join(repo, 'apps/gallery/dist');
const axe = await readFile(path.join(repo, 'node_modules/axe-core/axe.min.js'), 'utf8');
let site: Awaited<ReturnType<typeof serve>>;
let browser: Browser;
before(async () => {
  [site, browser] = await Promise.all([serve(dist), launch()]);
});
after(async () => {
  await browser?.close();
  await site?.close();
});

/** Opens a page and fails the test on script errors, missing files or any request to another host. */
async function visit(address: string, options: BrowserContextOptions = {}, prepare?: (p: Page) => Promise<void>, run?: (p: Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...options });
  const problems: string[] = [];
  try {
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`script error: ${e.message}`));
    page.on('response', (r) => void (r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`)));
    page.on('request', (r) => void (/^https?:/.test(r.url()) && !r.url().startsWith(site.url) && problems.push(`outside request ${r.url()}`)));
    await prepare?.(page);
    await page.goto(`${site.url}/${address}`, { waitUntil: 'load' });
    await run?.(page);
    assert.deepEqual(problems, []);
  } finally {
    await context.close();
  }
}
const phone: BrowserContextOptions = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
const pages = ['', 'devices/', 'devices/phone-slim/', 'devices/phone-fold/', 'devices/browser-window/', 'scenes/', 'docs/', 'docs/agents/', 'docs/commands/', 'docs/device-schema/'];

describe('every kind of page', { concurrency: 3 }, () => {
  for (const address of pages) {
    test(`${address || 'home'} has no accessibility violations and fits a phone`, async () => {
      for (const options of [{}, phone]) {
        await visit(address, { ...options, reducedMotion: 'reduce' }, undefined, async (page) => {
          await page.evaluate(axe);
          const found = await page.evaluate(async () => {
            const result = await (globalThis as any).axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] });
            return result.violations.map((v: any) => `${v.id}: ${v.nodes.slice(0, 3).map((n: any) => n.html.slice(0, 120)).join(' | ')}`);
          });
          assert.deepEqual(found, []);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'the page scrolls sideways');
          assert.equal(await page.locator('h1').count(), 1);
        });
      }
    });
  }
});

test('every internal link and file in the built pages exists', async () => {
  const files = (await readdir(dist, { recursive: true })).filter((f) => f.endsWith('.html'));
  const missing = new Set<string>();
  const ids = new Map<string, string>();
  for (const f of files) ids.set(f.replaceAll('\\', '/'), await readFile(path.join(dist, f), 'utf8'));
  for (const [f, html] of ids) {
    for (const [, raw] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const link = new URL(raw!.replaceAll('&amp;', '&'), `http://site/${f}`);
      if (link.host !== 'site' || !/^https?:$/.test(link.protocol)) continue;
      let target = decodeURIComponent(link.pathname).slice(1);
      if (target === '' || target.endsWith('/')) target += 'index.html';
      if (!(await stat(path.join(dist, target)).catch(() => null))?.isFile()) missing.add(`${f} -> ${raw}`);
      else if (link.hash && ids.has(target) && !ids.get(target)!.includes(`id="${decodeURIComponent(link.hash.slice(1))}"`)) missing.add(`${f} -> ${raw} (no such heading)`);
    }
  }
  assert.deepEqual([...missing], []);
});

test('pictures below the fold load when they are scrolled into view', async () => {
  await visit('', {}, undefined, async (page) => {
    const image = page.locator('.scenes img').last();
    assert.equal(await image.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0), false, 'loaded before it was needed');
    await image.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.scenes img')].at(-1)!.naturalWidth > 0);
  });
});

describe('catalogue', () => {
  test('filters live in the address, survive a reload and can be cleared by keyboard', async () => {
    await visit('devices/', {}, undefined, async (page) => {
      const count = page.locator('[data-count]');
      await page.getByLabel('Search').focus();
      await page.keyboard.type('fold');
      await page.getByLabel('Screens').selectOption('2');
      const text = await count.textContent();
      assert.match(text!, /^\d+ of \d+ devices$/);
      assert.match(page.url(), /q=fold/);
      await page.reload();
      assert.equal(await count.textContent(), text);
      await page.getByLabel('Search').fill('no such thing');
      const clear = page.locator('[data-clear]');
      assert.ok(await clear.isVisible(), 'an empty result explains itself');
      await clear.focus();
      await page.keyboard.press('Enter');
      assert.match((await count.textContent())!, /^\d+ devices$/);
      assert.equal(await page.evaluate(() => (document.activeElement as HTMLInputElement).name), 'q', 'focus returns to the search field');
      assert.equal(new URL(page.url()).search, '');
    });
  });
  test('works without JavaScript', async () => {
    await visit('devices/', { javaScriptEnabled: false }, undefined, async (page) => {
      assert.ok((await page.locator('.grid > li:visible').count()) >= 18);
      assert.equal(await page.locator('.filters:visible').count(), 0, 'controls that cannot work are not shown');
    });
  });
});

describe('device page', () => {
  test("a visitor's screenshot goes upright into the screen, without WebGL, and nothing leaves the tab", async () => {
    await using p = await project();
    const file = await quadrants(path.join(p.dir, 'mine.png'), 780, 1690);
    const noGpu = (page: Page) => page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext as any;
      (HTMLCanvasElement.prototype as any).getContext = function (type: string, ...rest: unknown[]) { return /webgl/.test(type) ? null : real.call(this, type, ...rest); };
    });
    await visit('devices/phone-slim/', {}, noGpu, async (page) => {
      const sent: string[] = [];
      page.on('request', (r) => void (r.method() !== 'GET' && sent.push(r.url())));
      await page.locator('[data-file]').setInputFiles(file);
      await page.waitForFunction(() => /fits the screen/.test(document.querySelector('[data-status]')!.textContent!));
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-save]').click()]);
      const out = path.join(p.dir, 'out.png');
      await download.saveAs(out);
      const r = await raster(out);
      const near = (x: number, y: number, want: readonly number[]) => assert.ok(r.at(Math.round(x * r.width), Math.round(y * r.height)).slice(0, 3).every((v, i) => Math.abs(v - want[i]!) < 6), `${x},${y}`);
      near(0.25, 0.25, QUADRANTS.tl);
      near(0.75, 0.25, QUADRANTS.tr);
      near(0.75, 0.75, QUADRANTS.br);
      near(0.25, 0.75, QUADRANTS.bl);
      assert.equal(r.at(0, 0)[3], 0, 'the background is transparent');
      await page.locator('[data-turn]').click();
      await page.waitForFunction(() => /3D is not available/.test(document.querySelector('[data-status]')!.textContent!));
      assert.ok(await page.locator('[data-flat]').isVisible(), 'the picture stays when 3D fails');
      assert.deepEqual(sent, []);
    });
  });
  test('3D loads only on request, turns with the keyboard and changes finish', async () => {
    await visit('devices/watch-round/', { reducedMotion: 'reduce' }, undefined, async (page) => {
      const loaded = () => page.evaluate(() => performance.getEntriesByType('resource').some((r) => /\.glb$|stage\./.test(r.name)));
      assert.equal(await loaded(), false);
      await page.locator('[data-turn]').click();
      const gl = page.locator('[data-gl]');
      await gl.waitFor({ state: 'visible', timeout: 20_000 });
      const look = async () => (await sharp(await gl.screenshot()).resize(80).removeAlpha().raw().toBuffer());
      const changed = (a: Buffer, b: Buffer) => a.reduce((n, v, i) => n + Number(Math.abs(v - b[i]!) > 12), 0);
      await page.waitForTimeout(300);
      const first = await look();
      assert.ok(new Set(first).size > 40, 'something is drawn');
      await gl.focus();
      for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      const turned = await look();
      assert.ok(changed(first, turned) > 200, 'arrow keys turn it');
      await page.keyboard.press('0');
      await page.waitForTimeout(150);
      assert.ok(changed(first, await look()) < 60, '0 returns to the first view');
      await page.locator('[name=finish]').nth(1).check({ force: true });
      await page.waitForTimeout(200);
      assert.ok(changed(first, await look()) > 60, 'the finish changes');
      assert.match((await page.locator('#cli').textContent())!, /--finish \S+ --screen/);
    });
  });
  test('a wrong file gets a useful message', async () => {
    await visit('devices/phone-slim/', {}, undefined, async (page) => {
      await page.locator('[data-file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
      assert.match((await page.locator('[data-status]').textContent())!, /notes\.txt is not an image/);
      await page.locator('[data-file]').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a png') });
      await page.waitForFunction(() => /could not be opened/.test(document.querySelector('[data-status]')!.textContent!));
    });
  });
});

test('the machine-readable files agree with each other', async () => {
  const read = async (f: string) => JSON.parse(await readFile(path.join(dist, f), 'utf8'));
  const registry = await read('catalog/registry.json');
  const ids: string[] = [];
  for (let n = 1, pages = 1; n <= pages; n++) {
    const page = await read(`catalog/pages/${n}.json`);
    pages = page.pages;
    ids.push(...page.devices.map((d: { id: string }) => d.id));
    assert.equal(page.next === null, n === pages);
  }
  assert.deepEqual(ids, registry.devices.map((d: { id: string }) => d.id));
  const llms = await readFile(path.join(dist, 'llms.txt'), 'utf8');
  for (const id of ids) assert.ok(llms.includes(`[${id}]`), id);
});

test('nothing moves by itself, and hover effects stop when reduced motion is on', async () => {
  for (const [reducedMotion, moves] of [['no-preference', true], ['reduce', false]] as const) {
    await visit('', { reducedMotion }, undefined, async (page) => {
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'an animation starts on its own');
      const link = page.locator('a:has(img)').filter({ hasText: '27-inch monitor' }).first();
      await link.scrollIntoViewIfNeeded();
      await link.hover();
      await page.waitForTimeout(350);
      const transform = await link.locator('img').evaluate((e) => getComputedStyle(e).transform);
      assert.equal(transform !== 'none', moves, `${reducedMotion}: ${transform}`);
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), moves ? 'smooth' : 'auto');
    });
  }
});

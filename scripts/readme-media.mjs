/**
 * Makes the README pictures, the demo GIF and the social preview.
 * Every device in them is a file the toolkit rendered; Chrome only sets the type around it.
 *   npm run media:readme -- [banner] [demo] [tiles] [social] [gif]
 */
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Catalog, recipeFromFlags, render } from 'bezelcraft';
import sharp from 'sharp';
import { launch } from '../packages/live/src/browser.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => path.join(root, ...p);
const wanted = process.argv.slice(2);
const want = (name) => !wanted.length || wanted.includes(name);
const catalog = await Catalog.open(root);
await Promise.all([mkdir(at('media/readme/devices'), { recursive: true }), mkdir(at('.cache/media'), { recursive: true })]);
const report = async (rel) => console.log(`${rel}  ${Math.round((await stat(at(rel))).size / 1024)} KB`);
const data = async (rel, type) => `data:${type};base64,${(await readFile(at(rel))).toString('base64')}`;
const page = async (browser, width, height, html, scale = 1) => {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
  const p = await context.newPage();
  await p.setContent(html, { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  return p;
};
const styles = async () => `
  @font-face { font-family: A; src: url(${await data('apps/gallery/src/assets/fonts/archivo.woff2', 'font/woff2')}); font-weight: 400 700; font-stretch: 100% 112%; }
  @font-face { font-family: M; src: url(${await data('apps/gallery/src/assets/fonts/martian-mono.woff2', 'font/woff2')}); font-weight: 400 700; }
  * { box-sizing: border-box; margin: 0; } body { background: #f0f0ec; color: #232629; font: 400 20px/1.5 A; overflow: hidden; }`;

if (want('banner')) {
  const recipe = await recipeFromFlags(catalog, { preset: 'trio', screens: ['laptop=examples/screens/laptop-thin.png', 'tablet=examples/screens/tablet-11.png', 'phone=examples/screens/phone-slim.png'], size: '2400x1350' });
  await render({ recipe, out: '.cache/media/banner.png', root, catalog, overwrite: true });
  await sharp(at('.cache/media/banner.png')).resize(2000).webp({ quality: 84, effort: 6 }).toFile(at('media/readme/banner.webp'));
  await report('media/readme/banner.webp');
}
if (want('demo')) {
  await sharp(at('examples/screens/phone-slim.png')).resize({ height: 900 }).webp({ quality: 88 }).toFile(at('media/readme/before.webp'));
  await sharp(at('media/scenes/hero-phone.webp')).resize({ height: 900 }).webp({ quality: 86 }).toFile(at('media/readme/after.webp'));
  await Promise.all([report('media/readme/before.webp'), report('media/readme/after.webp')]);
}
if (want('tiles')) {
  // One tile per device, on its own pale ground, so they read on GitHub's dark theme too.
  for (const d of catalog.registry.devices) {
    const inner = await sharp(at(`assets/devices/${d.id}/${d.version}/thumb.webp`)).resize(300, 210, { fit: 'inside' }).toBuffer();
    const mask = Buffer.from('<svg width="360" height="270"><rect width="360" height="270" rx="14"/></svg>');
    await sharp({ create: { width: 360, height: 270, channels: 4, background: '#f0f0ec' } }).composite([{ input: inner }, { input: mask, blend: 'dest-in' }]).webp({ quality: 84, alphaQuality: 90, effort: 6 }).toFile(at(`media/readme/devices/${d.id}.webp`));
  }
  console.log(`media/readme/devices  ${catalog.registry.devices.length} tiles`);
}
if (want('social')) {
  const browser = await launch();
  const p = await page(browser, 1280, 640, `<style>${await styles()}
    main { position: relative; width: 1280px; height: 640px; }
    img.mark { position: absolute; left: 64px; top: 52px; height: 46px; }
    h1 { position: absolute; left: 62px; top: 140px; font: 650 62px/1.02 A; font-stretch: 112%; letter-spacing: -0.035em; width: 520px; }
    p { position: absolute; left: 64px; top: 366px; width: 360px; font-size: 23px; line-height: 1.42; color: #3d4247; }
    img.hero { position: absolute; right: -150px; top: 88px; width: 1010px; mask-image: linear-gradient(#000 84%, transparent 99%), linear-gradient(90deg, transparent, #000 6%); mask-composite: intersect; }
  </style><main><img class="hero" src="${await data('media/site/hero-2000.webp', 'image/webp')}"><img class="mark" src="${await data('media/brand/wordmark-light.svg', 'image/svg+xml')}"><h1>Device mockups from one command</h1><p>Open devices. Renders on your computer. Works with coding agents.</p></main>`);
  await p.screenshot({ path: at('media/brand/social-preview.png') });
  await sharp(at('media/brand/social-preview.png')).jpeg({ quality: 90, mozjpeg: true }).toFile(at('media/brand/social-preview.jpg'));
  await rm(at('media/brand/social-preview.png'));
  await copyFile(at('media/brand/social-preview.jpg'), at('media/site/social.jpg'));
  await report('media/brand/social-preview.jpg');
  await browser.close();
}
if (want('gif')) {
  // The command really runs here; its printed line is what the GIF shows.
  const work = at('.cache/media/gif');
  await rm(work, { recursive: true, force: true });
  await mkdir(path.join(work, 'shots'), { recursive: true });
  await copyFile(at('examples/screens/phone-slim.png'), path.join(work, 'shots/home.png'));
  const args = ['render', '--preset', 'hero-phone', '--screen', 'shots/home.png', '--out', 'mockups/home.png'];
  const { stdout } = await promisify(execFile)(process.execPath, ['--conditions=bezelcraft-source', '--no-warnings', at('packages/bezelcraft/src/cli/main.ts'), ...args], { cwd: work });
  const [W, H] = [960, 540];
  const shot = `data:image/webp;base64,${(await sharp(path.join(work, 'shots/home.png')).resize({ height: 760 }).webp().toBuffer()).toString('base64')}`;
  const made = `data:image/webp;base64,${(await sharp(path.join(work, 'mockups/home.png')).resize({ width: 1200 }).webp({ quality: 92 }).toBuffer()).toString('base64')}`;
  const browser = await launch();
  const p = await page(browser, W, H, `<style>${await styles()}
    main { display: grid; grid-template-rows: 1fr auto; gap: 18px; padding: 22px; height: ${H}px; }
    .view { position: relative; min-height: 0; } .view img { position: absolute; border-radius: 8px; }
    #shot { height: 100%; left: 50%; transform: translateX(-50%); border: 1px solid #d2d2cb; } #made { height: 100%; left: 50%; transform: translateX(-50%); opacity: 0; }
    .name { position: absolute; left: 0; top: 0; font: 600 16px/1.4 A; }
    pre { height: 92px; padding: 16px 18px; border-radius: 8px; background: #232629; color: #f3f3ef; font: 400 13.5px/1.75 M; white-space: pre-wrap; } #out { color: #aab6f5; }
  </style><main><div class="view"><img id="shot" src="${shot}"><img id="made" src="${made}"><span class="name" id="name">shots/home.png</span></div><pre><span id="cmd"></span><span id="caret">▌</span>\n<span id="out"></span></pre></main>`);
  const frames = [];
  const delay = [];
  const snap = async (ms, state) => {
    await p.evaluate((s) => {
      const $ = (id) => document.getElementById(id);
      if (s.cmd !== undefined) $('cmd').textContent = s.cmd;
      if (s.out !== undefined) ($('out').textContent = s.out), ($('caret').textContent = '');
      if (s.mix !== undefined) ($('made').style.opacity = s.mix), ($('shot').style.opacity = s.mix < 1 ? 1 : 0);
      if (s.name) $('name').textContent = s.name;
    }, state);
    frames.push(await p.screenshot());
    delay.push(ms);
  };
  const text = `bezelcraft ${args.join(' ')}`;
  await snap(1100, { cmd: '' });
  for (let i = 4; i < text.length; i += 4) await snap(70, { cmd: text.slice(0, i) });
  await snap(500, { cmd: text });
  await snap(260, { out: stdout.trim() });
  for (const mix of [0.35, 0.7]) await snap(70, { mix });
  await snap(4200, { mix: 1, name: 'mockups/home.png' });
  await browser.close();
  await sharp(frames, { join: { animated: true } }).gif({ delay, loop: 0, effort: 10, colours: 200, dither: 0.6, interFrameMaxError: 6 }).toFile(at('media/readme/demo.gif'));
  await sharp(frames.at(-1)).webp({ quality: 88 }).toFile(at('media/readme/demo-still.webp'));
  console.log(stdout.trim(), `| ${frames.length} frames, ${(delay.reduce((a, b) => a + b) / 1000).toFixed(1)} s`);
  await Promise.all([report('media/readme/demo.gif'), report('media/readme/demo-still.webp')]);
}

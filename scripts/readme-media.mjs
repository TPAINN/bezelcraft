/**
 * Makes the README pictures, the demo GIF, the social preview and the launch picture.
 * `gallery` needs a built site.
 * Every device in them is a file the toolkit rendered; Chrome only sets the type around it.
 *   npm run media:readme -- [banner] [demo] [tiles] [social] [launch] [phones] [gallery] [gif]
 */
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Catalog, drawFrame, recipeFromFlags, render } from 'bezelcraft';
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

/** A device cut out along its edge, so that its picture is exactly as wide as the device. The file it comes from has a soft shadow. */
const cutout = async (id, MM, { finish, back } = {}) => {
  const device = await catalog.device(id);
  const file = `.cache/media/cut-${id}${back ? '-back' : ''}.png`;
  const box = drawFrame(device).bounds;
  const side = Math.max(1000, Math.ceil(Math.max(box.w, box.h) * MM * 2 * 1.35));
  const screen = `examples/screens/${device.poses.length > 1 ? `${id}-${device.poses[0].id}` : id}.png`;
  if (back) {
    const { renderLive } = await import('bezelcraft-live');
    await renderLive({ catalog, root, out: file, device: id, finish, screen, camera: { yaw: 180, pitch: 0, focalLength: 200, fill: 0.9 }, background: 'transparent', size: `${side}x${side}`, overwrite: true });
  } else await render({ recipe: await recipeFromFlags(catalog, { preset: 'isolated', device: id, finish, screens: [screen], size: `${side}x${side}` }), out: file, root, catalog, overwrite: true });
  const { data: px, info } = await sharp(at(file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let [l, t, r, b] = [info.width, info.height, 0, 0];
  for (let y = 0, i = 3; y < info.height; y++) for (let x = 0; x < info.width; x++, i += 4) if (px[i] > 200) [l, t, r, b] = [Math.min(l, x), Math.min(t, y), Math.max(r, x), Math.max(b, y)];
  const [w, h] = [r - l + 1, b - t + 1];
  if (Math.abs(w / h / (box.w / box.h) - 1) > 0.01) throw new Error(`${id}: cut-out is ${w}x${h}, the device is ${box.w}x${box.h} mm`);
  for (let i = 3; i < px.length; i += 4) if (px[i] < 120) px[i] = 0;
  const png = await sharp(px, { raw: info }).extract({ left: l, top: t, width: w, height: h }).resize(Math.round(box.w * MM * 2)).png().toBuffer();
  return { w: box.w * MM, h: box.h * MM, src: `data:image/png;base64,${png.toString('base64')}` };
};

if (want('banner')) {
  const recipe = await recipeFromFlags(catalog, { preset: 'trio', screens: ['laptop=examples/screens/laptop-thin-crate.png', 'tablet=examples/screens/tablet-11-crate.png', 'phone=examples/screens/phone-standard.png'], size: '2400x1350' });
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
  // One tile per device with its name, on its own pale ground, so they read on GitHub's dark theme too.
  const browser = await launch();
  const p = await page(browser, 180, 156, '', 2);
  const css = await styles();
  for (const d of catalog.registry.devices) {
    await p.setContent(`<style>${css} body { background: none; } figure { width: 180px; height: 156px; border-radius: 8px; background: #f0f0ec; text-align: center; }
      div { height: 122px; display: grid; place-items: center; } img { max-width: 150px; max-height: 98px; } figcaption { font: 550 14px/1 A; letter-spacing: -0.01em; }</style>
      <figure><div><img src="${await data(`assets/devices/${d.id}/${d.version}/thumb.webp`, 'image/webp')}"></div><figcaption>${d.name}</figcaption></figure>`, { waitUntil: 'load' });
    await p.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
    await sharp(await p.screenshot({ omitBackground: true })).webp({ quality: 86, alphaQuality: 90, effort: 6 }).toFile(at(`media/readme/devices/${d.id}.webp`));
  }
  await browser.close();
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
if (want('launch')) {
  // A cross-section of the devices in front of a television and a desktop computer, all at one scale. Sizes come from the device files.
  const MM = 0.8;
  const back = [['tv-55', 48], ['desktop-aio', 1090]];
  const front = ['laptop-studio', 'watch-round', 'tablet-13', 'phone-standard', 'phone-slim', 'phone-fold', 'tablet-11', 'watch-square', 'ereader', 'phone-max', 'laptop-convertible', 'phone-flip'];
  const img = (c, x) => `<img src="${c.src}" style="left:${x}px;bottom:0;width:${c.w}px">`;
  const [behind, row] = [[], []];
  for (const [id, x] of back) behind.push(img(await cutout(id, MM), x));
  const cuts = [];
  for (const id of front) cuts.push(await cutout(id, MM));
  const gap = (1600 - 2 * 56 - cuts.reduce((sum, c) => sum + c.w, 0)) / (cuts.length - 1);
  let x = 56;
  for (const c of cuts) {
    row.push(img(c, x));
    x += c.w + gap;
  }
  const browser = await launch();
  const p = await page(browser, 1600, 900, `<style>${await styles()}
    main { position: relative; width: 1600px; height: 900px; }
    h1 { position: absolute; left: 54px; top: 44px; font: 650 54px/1 A; font-stretch: 112%; letter-spacing: -0.035em; }
    .mark { position: absolute; right: 56px; top: 48px; height: 40px; }
    .stage { position: absolute; inset: 0 0 74px; } .stage img { position: absolute; }
    .front img { filter: drop-shadow(0 0 5px rgb(20 24 28 / .35)); }
    .rule { position: absolute; inset: auto 0 0; height: 74px; background-color: #2b3a9b; background-image: repeating-linear-gradient(90deg, #fff 0 2px, transparent 2px ${100 * MM}px), repeating-linear-gradient(90deg, rgb(255 255 255 / .55) 0 1px, transparent 1px ${10 * MM}px); background-size: 100% 26px, 100% 13px; background-repeat: no-repeat; }
  </style><main><h1>Open devices, one true scale</h1><img class="mark" src="${await data('media/brand/wordmark-light.svg', 'image/svg+xml')}"><div class="stage behind">${behind.join('')}</div><div class="stage front">${row.join('')}</div><div class="rule"></div></main>`, 1.5);
  await sharp(await p.screenshot()).jpeg({ quality: 88, mozjpeg: true }).toFile(at('media/brand/launch.jpg'));
  await report('media/brand/launch.jpg');
  await browser.close();
}
if (want('phones')) {
  // The phones people use now, at one scale: two with a pill-shaped camera area, two with a round hole.
  const MM = 3.5;
  const row = [];
  for (const [id, options, name, note] of [
    ['phone-max', { finish: 'orange', back: true }, 'Large phone', 'Back, in orange'],
    ['phone-max', { finish: 'orange' }, 'Large phone', 'Pill camera area'],
    ['phone-standard', { finish: 'silver' }, 'Standard phone', 'Pill camera area'],
    ['phone-slim', { finish: 'graphite' }, 'Slim phone', 'Round camera hole'],
    ['phone-compact', { finish: 'sage' }, 'Compact phone', 'Round camera hole'],
  ]) {
    const c = await cutout(id, MM, options);
    row.push(`<figure style="width:${c.w}px"><img src="${c.src}" style="width:${c.w}px"><figcaption><b>${name}</b><br>${note}</figcaption></figure>`);
  }
  const browser = await launch();
  const p = await page(browser, 1600, 860, `<style>${await styles()}
    main { position: relative; width: 1600px; height: 860px; background: #2b3a9b; color: #fff; }
    h1 { position: absolute; left: 70px; top: 48px; font: 650 50px/1 A; font-stretch: 112%; letter-spacing: -0.035em; }
    .mark { position: absolute; right: 72px; top: 52px; height: 38px; }
    .row { position: absolute; inset: auto 72px 42px; display: flex; justify-content: space-between; align-items: flex-end; }
    figure img { display: block; filter: drop-shadow(0 14px 22px rgb(8 12 48 / .45)); } figcaption { margin-top: 22px; font-size: 20px; line-height: 1.35; color: #dfe3f3; } b { font-weight: 600; color: #fff; }
  </style><main><h1>Today’s phones, at one true scale</h1><img class="mark" src="${await data('media/brand/wordmark-dark.svg', 'image/svg+xml')}"><div class="row">${row.join('')}</div></main>`, 1.5);
  await sharp(await p.screenshot()).resize(2000).webp({ quality: 86, effort: 6 }).toFile(at('media/readme/phones.webp'));
  await report('media/readme/phones.webp');
  await browser.close();
}
if (want('gallery')) {
  const { serve } = await import('../tests/static-server.ts');
  const [browser, site] = [await launch(), await serve(at('apps/gallery/dist'))];
  for (const [name, address] of [['gallery', ''], ['gallery-device', 'devices/phone-slim/']]) {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
    await p.goto(`${site.url}/${address}`, { waitUntil: 'networkidle' });
    await sharp(await p.screenshot()).webp({ quality: 86, effort: 6 }).toFile(at(`media/readme/${name}.webp`));
    await report(`media/readme/${name}.webp`);
  }
  await browser.close();
  await site.close();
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

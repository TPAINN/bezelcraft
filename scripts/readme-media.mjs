/**
 * Makes the README pictures, the demo GIF, the social preview and the launch picture.
 * `gallery` needs a built site. `film` and `cards` need the frames that scripts/film.mjs leaves in .cache/film.
 * Every device in them is a file the toolkit rendered; Chrome only sets the type around it.
 *   npm run media:readme -- [demo] [film] [cards] [rounded] [agents] [buttons] [tiles] [social] [launch] [phones] [gallery] [gif]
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

/** GitHub draws a grey table around pictures in columns and cannot round them, so the corners are cut into the files. */
const rounded = async (input, width, height, r, options = {}) =>
  sharp(await sharp(input).resize(width, height, { fit: 'cover', ...options }).ensureAlpha().png().toBuffer())
    .composite([{ input: Buffer.from(`<svg width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${r}"/></svg>`), blend: 'dest-in' }]);
const webp = async (image, rel, quality = 86) => {
  await image.webp({ quality, alphaQuality: 90, effort: 6, smartSubsample: true }).toFile(at(rel));
  await report(rel);
};
/** Three pictures in a row, with the gap inside the files: without a space between them they fill the width exactly, and their outer edges line up with a wide picture. */
const [CELL, GAP] = [834, 30];
const inRow = async (input, column, height, rel) => {
  const [left, right] = [[0, 20], [10, 10], [20, 0]][column];
  const picture = await (await rounded(input, CELL - GAP + 10, height, 40)).png().toBuffer();
  await webp(sharp(picture).extend({ left, right, bottom: 12, background: '#0000' }), rel);
};

if (want('demo')) {
  // One picture instead of two columns: the plain screenshot, and what the command made of it.
  const browser = await launch();
  const p = await page(browser, 1600, 800, `<style>${await styles()}
    body { background: none; } main { display: grid; grid-template-columns: 500px 1fr; gap: 20px; width: 1600px; height: 800px; }
    section { position: relative; overflow: hidden; border-radius: 28px; } .in { background: #a7b2f5; } .out { background: #e6e5e0; }
    .in img { position: absolute; left: 50%; top: 112px; height: 610px; transform: translateX(-50%); border-radius: 10px; box-shadow: 0 18px 40px rgb(30 40 120 / .28); }
    .out img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    b { position: absolute; left: 34px; top: 30px; z-index: 1; font: 650 34px/1.2 A; font-stretch: 112%; letter-spacing: -0.03em; color: #141c4d; } .out b { color: #232629; }
  </style><main><section class="in"><b>Your screenshot</b><img src="${await data('examples/screens/phone-slim.png', 'image/png')}"></section><section class="out"><b>Your mockup</b><img src="${await data('media/scenes/hero-phone.webp', 'image/webp')}"></section></main>`);
  await webp(sharp(await p.screenshot({ omitBackground: true })), 'media/readme/demo.webp');
  await browser.close();
}
if (want('film')) {
  // GitHub removes video players from a README. This plays there by itself, and links to the film with sound.
  // Below quality 90, WebP leaves blocks of older frames on slow gradients.
  // It starts once the phone is in view, so a slow connection never shows an empty picture.
  const [W, H, START, TOTAL] = [1000, 562, 12, 360];
  const frame = (i) => at(`.cache/film/titled/${String(i).padStart(4, '0')}.png`);
  const order = Array.from({ length: TOTAL / 2 }, (_, i) => (START + i * 2) % TOTAL);
  const frames = await Promise.all(order.map(async (i) => (await rounded(frame(i), W, H, 18)).png({ compressionLevel: 1 }).toBuffer()));
  await sharp(frames, { join: { animated: true } }).webp({ quality: 90, alphaQuality: 60, effort: 4, smartSubsample: true, delay: frames.map(() => 83), loop: 0 }).toFile(at('media/brand/film-preview.webp'));
  await report('media/brand/film-preview.webp');
  await webp(await rounded(frame(TOTAL - 1), W * 2, H * 2, 36), 'media/brand/film-still.webp');
}
if (want('cards')) {
  // A card for each kind of device, in the colours of the film. Numbers: the frame, and where its square begins.
  const browser = await launch();
  const p = await page(browser, 814, 720, '');
  const css = await styles();
  let n = 0;
  await mkdir(at('media/readme/cards'), { recursive: true });
  for (const [id, name, frame, left] of [['phones', 'Phones', 189, 720], ['foldables', 'Foldables', 225, 560], ['laptops', 'Laptops', 213, 430], ['tablets', 'Tablets', 237, 560], ['watches', 'Watches', 201, 690], ['desktops', 'Desktops', 261, 620]]) {
    const photo = await sharp(at(`.cache/film/frames/${String(frame).padStart(4, '0')}.png`)).extract({ left, top: 0, width: 1200, height: 1080 }).resize(814, 720).png().toBuffer();
    await p.setContent(`<style>${css} body { background: none; } figure { position: relative; width: 814px; height: 720px; } img { display: block; width: 100%; }
      figcaption { position: absolute; left: 28px; bottom: 28px; padding: 17px 28px 19px; border-radius: 99px; background: #fff; color: #141c4d; font: 650 38px/1 A; font-stretch: 112%; letter-spacing: -0.03em; }</style>
      <figure><img src="data:image/png;base64,${photo.toString('base64')}"><figcaption>${name}</figcaption></figure>`, { waitUntil: 'load' });
    await p.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
    await inRow(await p.screenshot(), n++ % 3, 720, `media/readme/cards/${id}.webp`);
  }
  await browser.close();
}
if (want('rounded')) {
  await mkdir(at('media/readme/scenes'), { recursive: true });
  for (const [i, name] of ['camera', 'crown', 'keys'].entries()) await inRow(at(`media/brand/${name}.webp`), i, 720, `media/readme/${name}.webp`);
  for (const [i, name] of ['tent', 'foldables', 'flat-lay', 'desk', 'watches', 'sunlit'].entries()) await inRow(at(`media/scenes/${name}.webp`), i % 3, 610, `media/readme/scenes/${name}.webp`);
}
if (want('agents')) {
  const browser = await launch();
  const p = await page(browser, 1600, 720, `<style>${await styles()}
    body { background: none; } main { position: relative; width: 1600px; height: 720px; border-radius: 28px; overflow: hidden; background: #2b3a9b; }
    p { position: absolute; left: 64px; top: 50%; width: 560px; transform: translateY(-50%); padding: 34px 38px 38px; border-radius: 30px 30px 30px 6px; background: #fff; color: #141c4d; font: 600 38px/1.28 A; letter-spacing: -0.02em; }
    img { position: absolute; right: 56px; top: 50%; width: 850px; transform: translateY(-50%); border-radius: 20px; box-shadow: 0 30px 60px rgb(8 12 48 / .4); }
  </style><main><p>Capture our home page on a phone and a laptop, and make a hero image for the README.</p><img src="${await data('media/scenes/laptop-phone.webp', 'image/webp')}"></main>`);
  await webp(sharp(await p.screenshot({ omitBackground: true })), 'media/readme/agents.webp');
  await browser.close();
}
if (want('buttons')) {
  const browser = await launch();
  const p = await page(browser, 700, 200, '', 3);
  const css = await styles();
  for (const [id, text, look] of [['watch', '<i></i>Watch with sound', 'background: #2f45d8; color: #fff'], ['try', 'Try it', 'background: #dfe3fb; color: #141c4d'], ['agents', 'Give it to your agent', 'background: #dfe3fb; color: #141c4d']]) {
    await p.setContent(`<style>${css} body { background: none; } span { display: inline-flex; align-items: center; gap: 10px; height: 44px; padding: 0 22px 1px; border-radius: 22px; font: 600 17px/1 A; letter-spacing: -0.01em; ${look}; } i { border: solid transparent; border-width: 7px 0 7px 11px; border-left-color: #fff; }</style><span>${text}</span>`, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await webp(sharp(await p.locator('span').screenshot({ omitBackground: true })), `media/readme/button-${id}.webp`, 92);
  }
  await browser.close();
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
    img.mark { position: absolute; right: 64px; top: 56px; height: 42px; }
    h1 { position: absolute; left: 62px; top: 50px; font: 650 44px/1.1 A; font-stretch: 112%; letter-spacing: -0.035em; }
    p { position: absolute; left: 64px; top: 112px; font-size: 24px; line-height: 1.4; color: #3d4247; }
    body { background: #f2f2ef; } img.hero { position: absolute; left: 0; top: 92px; width: 1280px; mask-image: linear-gradient(transparent 2%, #000 12%); } main > :not(.hero) { z-index: 1; }
  </style><main><img class="hero" src="${await data('media/brand/hero.webp', 'image/webp')}"><img class="mark" src="${await data('media/brand/wordmark-light.svg', 'image/svg+xml')}"><h1>Device mockups from one command</h1><p>Your screenshot in, a realistic picture out. Nothing is uploaded.</p></main>`);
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
  // The phones people use now, at one scale: three with a pill-shaped camera area, one with a notch.
  const MM = 3.5;
  const row = [];
  for (const [id, options, name, note] of [
    ['phone-max', { finish: 'orange', back: true }, 'Large phone', 'Back, in orange'],
    ['phone-max', { finish: 'orange' }, 'Large phone', 'Pill camera area'],
    ['phone-standard', { finish: 'silver' }, 'Standard phone', 'Pill camera area'],
    ['phone-slim', { finish: 'graphite' }, 'Slim phone', 'Pill camera area'],
    ['phone-compact', { finish: 'sage' }, 'Compact phone', 'Notch'],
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
  await webp(await rounded(await p.screenshot(), 2000, 1075, 36), 'media/readme/phones.webp');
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

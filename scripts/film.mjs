/**
 * The 15-second film: 3D frames from Blender, titles from Chrome, sound from code.
 *   node --conditions=bezelcraft-source scripts/film.mjs [--tall] [--blender <path>] [--titles-only] [--sheet 0,60,120]
 *
 * --tall makes the upright film for stories, 1080 x 1920. Its words stay clear of the bars that apps lay over the top and the bottom.
 * Rendered frames stay in .cache/film/frames, and a stopped run goes on where it ended.
 * GitHub does not play a video from the repository, so the README links to an upload of the wide film. After a remake, upload it again: docs/maintainers/publishing.md.
 * --titles-only leaves the 3D frames as they are; --sheet writes a few finished frames to .cache/film/sheet.jpg and stops.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { launch } from '../packages/live/src/browser.ts';
import { soundtrack, wav } from './film/sound.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const blender = value('--blender') ?? process.env.BLENDER ?? 'blender';
const tall = args.includes('--tall');
const [W, H] = tall ? [1080, 1920] : [1920, 1080];
const cache = path.join(root, tall ? '.cache/film-story' : '.cache/film');
const [raw, done] = [path.join(cache, 'frames'), path.join(cache, 'titled')];
const [FRAMES, FPS] = [360, 24];
const takes = ['snap', 'lenses', 'watch', 'keys', 'fold', 'tablet', 'flip', 'monitor', 'finale'];

const run = (script, ...rest) => {
  const r = spawnSync(blender, ['-b', '--factory-startup', '--python-exit-code', '3', '-P', path.join(root, 'scripts/asset-pipeline/blender', script), '--', ...rest], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`Blender failed on ${script} ${rest.at(-1)}:\n${(r.stdout + r.stderr).slice(-2500)}`);
};

/** Each title: first and last frame, lines, and where it stands. Text never says more than the pictures can prove. */
const INK = '#171d3d';
const words = ['Watches.', 'Laptops.', 'Foldables.', 'Tablets.', 'Flip phones.', 'Desktops.'];
const card = (i) => ({ from: 192 + i * 12, to: 203 + i * 12, color: INK, lines: [words[i]], quick: true, cut: true });
/** `y` is the middle of a title in the wide film and its upper edge in the upright one. */
const titles = tall ? [
  { from: 6, to: 66, x: 84, y: 280, size: 146, color: INK, lines: ['Your', 'screenshot.'] },
  { from: 72, to: 119, x: 84, y: 280, size: 146, color: INK, lines: ['Your', 'mockup.'], cut: true },
  { from: 124, to: 191, x: 84, y: 270, size: 134, color: '#ffffff', lines: ['Made to be', 'looked at', 'closely.'], cut: true },
  ...words.map((_, i) => ({ ...card(i), x: 84, y: 330, size: 140 })),
  { from: 282, to: 359, x: 540, y: 290, size: 176, color: INK, lines: ['Bezelcraft'], small: 'Free and open source.<br>github.com/TPAINN/bezelcraft', smallFrom: 294, center: true, cut: true },
] : [
  { from: 6, to: 66, x: 130, y: 540, size: 128, color: INK, lines: ['Your', 'screenshot.'] },
  { from: 72, to: 119, x: 130, y: 540, size: 128, color: INK, lines: ['Your', 'mockup.'], small: 'One command. Nothing is uploaded.', smallFrom: 84, cut: true },
  { from: 124, to: 191, x: 130, y: 540, size: 112, color: '#ffffff', lines: ['Made to be', 'looked at', 'closely.'], cut: true },
  ...words.map((_, i) => ({ ...card(i), x: 90, y: i === 1 ? 160 : 540, size: 96 })),
  { from: 282, to: 359, x: 960, y: 172, size: 138, color: INK, lines: ['Bezelcraft'], small: 'Free and open source.  github.com/TPAINN/bezelcraft', smallFrom: 294, center: true, cut: true },
];

if (!args.includes('--titles-only')) {
  await mkdir(raw, { recursive: true });
  for (const take of takes) run('film.py', root, raw, take, ...(tall ? ['--tall'] : []));
}

const font = `data:font/woff2;base64,${(await readFile(path.join(root, 'apps/gallery/src/assets/fonts/archivo.woff2'))).toString('base64')}`;
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
await page.setContent(`<style>
  @font-face { font-family: A; src: url(${font}); font-weight: 400 700; font-stretch: 100% 112%; }
  * { margin: 0; box-sizing: border-box; } html, body { background: transparent; overflow: hidden; }
  .t { position: absolute; font: 700 100px/1.02 A; font-stretch: 112%; letter-spacing: -0.035em; white-space: nowrap; }
  .t.center { text-align: center; }
  .line { display: block; overflow: hidden; padding: 0.06em 0.06em 0.16em; margin: 0 -0.06em -0.16em; }
  .line span { display: inline-block; }
  .small { font: 500 ${tall ? 48 : 38}px/1.4 A; letter-spacing: -0.01em; margin-top: 26px; }
</style><body></body>`);
await page.evaluate(() => document.fonts.load('700 100px A').then(() => document.fonts.load('500 38px A')));

/** A title rises line by line out of its own base line and leaves the same way. */
const draw = (f) => {
  const out = (t) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 4;
  return titles.filter((t) => f >= t.from && f <= t.to).map((t) => {
    const length = t.quick ? 5 : 13;
    const leave = t.cut ? 0 : Math.max(0, (f - (t.to - 7)) / 7) ** 3;
    const line = (text, i) => `<span class="line"><span style="transform:translateY(${(1 - out((f - t.from + 1 - i * (t.quick ? 0 : 3)) / length)) * 118 - leave * 118}%)">${text}</span></span>`;
    const s = t.small ? out((f - t.smallFrom) / 14) : 0;
    return `<div class="t${t.center ? ' center' : ''}" style="left:${t.x}px;top:${t.y}px;color:${t.color};font-size:${t.size}px;transform:translate(${t.center ? '-50%' : '0'},${tall ? '0' : '-50%'})">${t.lines.map(line).join('')}${t.small ? `<div class="small" style="opacity:${s};transform:translateY(${(1 - s) * 16}px)">${t.small}</div>` : ''}</div>`;
  }).join('');
};

const sheet = value('--sheet')?.split(',').map(Number);
await mkdir(done, { recursive: true });
const list = sheet ?? Array.from({ length: FRAMES }, (_, i) => i);
const missing = list.filter((f) => f < 0 || f >= FRAMES);
if (missing.length) throw new Error(`There is no frame ${missing.join(', ')}`);
const name = (f) => `${String(f).padStart(4, '0')}.png`;
const shots = [];
for (const f of list) {
  const html = draw(f);
  const picture = sharp(path.join(raw, name(f)));
  if (html) {
    await page.evaluate((h) => { document.body.innerHTML = h; }, html);
    picture.composite([{ input: await page.screenshot({ omitBackground: true }) }]);
  }
  await picture.removeAlpha().png({ compressionLevel: 3 }).toFile(path.join(done, name(f)));
  shots.push(path.join(done, name(f)));
}
await browser.close();

if (sheet) {
  const [w, h, cols] = tall ? [324, 576, 6] : [640, 360, 3];
  const tiles = await Promise.all(shots.map(async (s, i) => ({ input: await sharp(s).resize(w, h).toBuffer(), left: (i % cols) * w, top: Math.floor(i / cols) * h })));
  await sharp({ create: { width: w * cols, height: h * Math.ceil(shots.length / cols), channels: 3, background: '#fff' } }).composite(tiles).jpeg({ quality: 90 }).toFile(path.join(cache, 'sheet.jpg'));
  console.log(path.relative(root, path.join(cache, 'sheet.jpg')));
} else {
  const files = (await readdir(done)).filter((n) => n.endsWith('.png'));
  if (files.length !== FRAMES) throw new Error(`${files.length} frames instead of ${FRAMES}`);
  const sound = soundtrack(FRAMES / FPS);
  await writeFile(path.join(cache, 'sound.wav'), wav(sound.channels));
  const film = path.join(root, `media/brand/${tall ? 'film-story' : 'film'}.mp4`);
  await rm(film, { force: true });
  run('encode.py', done, path.join(cache, 'sound.wav'), film, String(FPS));
  console.log(`${path.relative(root, film)}  ${((await stat(film)).size / 1048576).toFixed(1)} MB, sound ${sound.loudness.toFixed(1)} LUFS, peak ${sound.peak.toFixed(1)} dB`);
}

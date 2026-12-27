/**
 * Makes the social adverts: Blender photographs the devices, Chrome sets the words.
 *   node --conditions=bezelcraft-source scripts/ads.mjs [advert ...] [--blender <path>] [--titles-only] [--raw <folder>] [--out <folder>]
 *
 * Stories are 1080 x 1920, posts 1080 x 1350 and squares 1080 x 1080. Words in a story stay clear of the bars that apps lay over it.
 * Photographs stay in .cache/ads, so --titles-only can set new words in seconds.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { launch } from '../packages/live/src/browser.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const take = (name, other) => { const i = args.indexOf(name); return i < 0 ? other : args.splice(i, 2)[1]; };
const blender = take('--blender', process.env.BLENDER ?? 'blender');
const raw = path.resolve(root, take('--raw', '.cache/ads'));
const out = path.resolve(root, take('--out', 'media/brand/ads'));
const titlesOnly = args.includes('--titles-only');

const INK = '#171d3d';
const HEIGHT = { story: 1920, post: 1350, square: 1080 };
/** Text never says more than the pictures can prove. */
const ADS = {
  before: { lines: ['Screenshot in.', 'Mockup out.'], shapes: ['story', 'post'] },
  laptop: { lines: ['Your site,', 'in good light.'], shapes: ['story', 'post'] },
  lenses: { lines: ['Made to be', 'looked at', 'closely.'], color: '#ffffff', shapes: ['story', 'post'] },
  watches: { lines: ['Small screens', 'count too.'], shapes: ['story', 'post'] },
  foldables: { lines: ['It folds. So does', 'your screenshot.'], shapes: ['story', 'post'] },
  everything: { lines: ['Bezelcraft'], center: true, small: 'Free and open source.<br>github.com/TPAINN/bezelcraft', shapes: ['story', 'post', 'square'] },
};
const named = args.filter((a) => !a.startsWith('--'));
for (const n of named) if (!ADS[n]) throw new Error(`Unknown advert "${n}". Available: ${Object.keys(ADS).join(', ')}`);
const jobs = (named.length ? named : Object.keys(ADS)).flatMap((name) => ADS[name].shapes.map((shape) => ({ name, shape })));

await Promise.all([mkdir(raw, { recursive: true }), mkdir(out, { recursive: true })]);
if (!titlesOnly) {
  for (const { name, shape } of jobs) {
    const r = spawnSync(blender, ['-b', '--factory-startup', '--python-exit-code', '3', '-P', path.join(root, 'scripts/asset-pipeline/blender/ads.py'), '--', root, raw, name, shape], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`Blender failed on ${name} ${shape}:\n${(r.stdout + r.stderr).slice(-2500)}`);
  }
}

const font = `data:font/woff2;base64,${(await readFile(path.join(root, 'apps/gallery/src/assets/fonts/archivo.woff2'))).toString('base64')}`;
const mark = (await readFile(path.join(root, 'media/brand/logo.svg'), 'utf8')).replace(/fill="#[0-9a-fA-F]{3,6}"/g, 'fill="currentColor"');
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1080, height: 1920 } })).newPage();
await page.setContent(`<style>
  @font-face { font-family: A; src: url(${font}); font-weight: 400 700; font-stretch: 100% 112%; }
  * { margin: 0; box-sizing: border-box; } html, body { background: transparent; overflow: hidden; }
  main { position: absolute; left: 84px; right: 84px; font-family: A; }
  main.center { text-align: center; left: 0; right: 0; }
  .brand { display: flex; align-items: center; gap: 14px; font-size: 38px; font-weight: 650; font-stretch: 112%; letter-spacing: -0.02em; margin-bottom: 34px; }
  .brand svg { height: 50px; width: auto; }
  h1 { font-weight: 700; font-stretch: 112%; line-height: 1.02; letter-spacing: -0.035em; white-space: nowrap; }
  p { font: 500 42px/1.4 A; letter-spacing: -0.01em; margin-top: 24px; }
</style><body></body>`);
await page.evaluate(() => Promise.all(['700 100px A', '500 42px A'].map((f) => document.fonts.load(f))));

for (const { name, shape } of jobs) {
  const ad = ADS[name];
  const height = HEIGHT[shape];
  const top = shape === 'story' ? 280 : shape === 'post' ? 84 : 70;
  await page.setViewportSize({ width: 1080, height });
  const wide = await page.evaluate(({ ad, mark, top, most, INK }) => {
    document.body.innerHTML = `<main class="${ad.center ? 'center' : ''}" style="top:${top}px;color:${ad.color ?? INK}">${ad.center ? '' : `<div class="brand">${mark}<span>Bezelcraft</span></div>`}<h1>${ad.lines.map((l) => `<span>${l}</span>`).join('<br>')}</h1>${ad.small ? `<p>${ad.small}</p>` : ''}</main>`;
    const h1 = document.querySelector('h1');
    // The longest line fills the column, up to the size of the film's titles.
    h1.style.fontSize = '100px';
    const longest = Math.max(...[...h1.querySelectorAll('span')].map((s) => s.getBoundingClientRect().width));
    h1.style.fontSize = `${Math.min(most, Math.floor((912 / longest) * 100))}px`;
    return Math.max(...[...h1.querySelectorAll('span')].map((s) => s.getBoundingClientRect().right));
  }, { ad, mark, top, most: ad.center ? 170 : shape === 'story' ? 136 : 124, INK });
  if (wide > 1080 - 60) throw new Error(`${name} ${shape}: a line ends at ${Math.round(wide)} px`);
  const words = await page.screenshot({ omitBackground: true });
  const photo = await sharp(path.join(raw, `${name}-${shape}.png`)).resize(1080, height, { fit: 'fill' }).removeAlpha().toBuffer();
  const file = path.join(out, `instagram-${shape}-${name}.jpg`);
  await sharp(photo).composite([{ input: words }]).jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' }).toFile(file);
  console.log(`${path.relative(root, file)}  ${Math.round((await stat(file)).size / 1024)} KB`);
}
await browser.close();

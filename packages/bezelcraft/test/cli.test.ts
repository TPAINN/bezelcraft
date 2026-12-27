import assert from 'node:assert/strict';
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, test } from 'node:test';
import { QUADRANTS, cleaned, cli, distance, project, quadrants, raster, repo } from '../../../tests/helpers.ts';

const exists = (p: string) => access(p).then(() => true, () => false);

describe('command line', { concurrency: 3 }, () => {
  test('render writes an image and prints one JSON object', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'home.png'), 780, 1690);
    const r = await cli(['render', '--screen', 'home.png', '--device', 'phone-slim', '--size', '480', '--out', 'out/m.png', '--save-recipe', 'out/m.recipe.json', '--json'], p.dir);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stderr, '');
    const json = JSON.parse(r.stdout);
    assert.equal(json.ok, true);
    assert.deepEqual([json.output.path, json.output.width], ['out/m.png', 480]);
    assert.ok(!r.stdout.includes(p.dir.replaceAll('\\', '\\\\')), 'output reveals the machine path');
    const again = await cli(['render', '--recipe', 'out/m.recipe.json', '--out', 'out/n.png', '--json'], p.dir);
    assert.equal(JSON.parse(again.stdout).output.sha256, json.output.sha256);
    const credits = await cli(['credits', '--recipe', 'out/m.recipe.json', '--json'], p.dir);
    assert.equal(JSON.parse(credits.stdout).items[0].license, 'CC0-1.0');
  });

  test('answers stay short and never contain the screenshot itself', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'home.png'), 780, 1690);
    for (const out of ['m.png', 'm.svg']) {
      const r = await cli(['render', '--screen', 'home.png', '--device', 'phone-slim', '--size', '480', '--out', out, '--json'], p.dir);
      const json = JSON.parse(r.stdout);
      assert.deepEqual(json.screens[0].source, { width: 780, height: 1690 }, out);
      assert.ok(r.stdout.length < 1500, `${out}: the answer is ${r.stdout.length} characters long`);
    }
  });

  test('the plain answer is a few short lines and says when the background is transparent', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'home.png'), 780, 1690);
    for (const [out, bg, clear] of [['a.png', 'transparent', true], ['b.png', '#dfe6f2', false]] as const) {
      const r = await cli(['render', '--screen', 'home.png', '--device', 'phone-slim', '--size', '480', '--bg', bg, '--out', out], p.dir);
      assert.equal(r.code, 0, r.stderr);
      assert.ok(r.stdout.length < 300, `the answer is ${r.stdout.length} characters long`);
      assert.equal(r.stdout.includes('transparent background'), clear, out);
      assert.equal((await raster(path.join(p.dir, out))).at(1, 1)[3] === 0, clear, `${out}: the corner pixel`);
    }
  });

  test('batch renders a folder on several devices, and one damaged file does not stop the rest', async (t) => {
    const p = await cleaned(t, project());
    const shots = path.join(p.dir, 'Οθόνες της εφαρμογής');
    await mkdir(shots);
    await quadrants(path.join(shots, 'home page.png'), 390, 844);
    await quadrants(path.join(shots, 'ünter.png'), 390, 844);
    await writeFile(path.join(shots, 'zz broken.png'), 'not an image');
    await writeFile(path.join(shots, 'notes.txt'), 'ignored');
    const args = ['batch', '--screens', 'Οθόνες της εφαρμογής', '--out-dir', 'my mockups/v2', '--device', 'phone-slim', '--device', 'tablet-11', '--size', '320', '--format', 'webp', '--json'];
    const r = await cli(args, p.dir);
    assert.equal(r.code, 13, r.stderr);
    const json = JSON.parse(r.stdout);
    assert.deepEqual([json.ok, json.made, json.failed], [false, 4, 2]);
    assert.deepEqual((await readdir(path.join(p.dir, 'my mockups/v2'))).sort(), ['home page-phone-slim.webp', 'home page-tablet-11.webp', 'ünter-phone-slim.webp', 'ünter-tablet-11.webp'].sort());
    assert.deepEqual([...new Set(json.items.filter((i: { ok: boolean }) => !i.ok).map((i: { error: { code: string } }) => i.error.code))], ['E_INPUT']);
    const again = await cli(args, p.dir);
    assert.equal(JSON.parse(again.stdout).error.code, 'E_EXISTS');
  });

  test('batch finds problems with names before it renders anything', async (t) => {
    const p = await cleaned(t, project());
    await mkdir(path.join(p.dir, 'shots'));
    await mkdir(path.join(p.dir, 'none'));
    await quadrants(path.join(p.dir, 'shots/a.png'), 390, 844);
    await quadrants(path.join(p.dir, 'shots/a.webp'), 390, 844);
    const run = async (...args: string[]) => JSON.parse((await cli(['batch', ...args, '--json'], p.dir)).stdout).error.code;
    assert.deepEqual(await Promise.all([
      run('--screens', 'shots', '--out-dir', 'out'),
      run('--screens', 'none', '--out-dir', 'out'),
      run('--screens', 'shots/a.png', '--out-dir', 'out'),
      run('--screens', '..', '--out-dir', 'out'),
      run('--screens', 'shots', '--out-dir', '../out'),
      run('--screens', 'shots', '--out-dir', 'out', '--preset', 'trio'),
    ]), ['E_USAGE', 'E_NOT_FOUND', 'E_INPUT', 'E_PATH_SCOPE', 'E_PATH_SCOPE', 'E_UNSUPPORTED']);
    assert.equal(await exists(path.join(p.dir, 'out')), false);
  });

  test('describe explains a device or a scene, and its example command works as printed', async (t) => {
    const p = await cleaned(t, project());
    const [a, b] = await Promise.all(['describe', 'inspect'].map((c) => cli([c, 'phone-fold', '--json'], p.dir)));
    assert.equal(a!.stdout, b!.stdout);
    const scene = await cli(['describe', 'hero-phone'], p.dir);
    const line = /^bezelcraft (render .+)$/m.exec(scene.stdout)![1]!;
    await quadrants(path.join(p.dir, 'phone.png'), 780, 1690);
    const made = await cli([...line.split(' '), '--size', '400'], p.dir);
    assert.equal(made.code, 0, made.stderr);
    assert.equal(JSON.parse((await cli(['describe', 'nothing-here', '--json'], p.dir)).stdout).error.code, 'E_NOT_FOUND');
  });

  test('cover fills the screen and contain shows the whole screenshot', async (t) => {
    const p = await cleaned(t, project());
    // Twice as wide as tall, on an upright phone.
    await quadrants(path.join(p.dir, 'wide.png'), 1600, 800);
    const at = async (fit: string) => {
      const r = await cli(['render', '--screen', 'wide.png', '--preset', 'isolated', '--shadow', '0', '--fit', fit, '--size', '600x600', '--out', `${fit}.png`], p.dir);
      assert.equal(r.code, 0, r.stderr);
      return raster(path.join(p.dir, `${fit}.png`));
    };
    const [cover, contain] = [await at('cover'), await at('contain')];
    const seen = (image: typeof cover) => Object.entries(QUADRANTS).filter(([, c]) => { for (let y = 60; y < 540; y += 6) for (let x = 180; x < 420; x += 6) if (distance(image.at(x, y), c) < 6) return true; return false; }).length;
    assert.deepEqual([seen(cover), seen(contain)], [4, 4]);
    // Low on the screen: cover still shows the screenshot, contain shows its padding.
    assert.ok(distance(cover.at(285, 450), QUADRANTS.bl) < 6, `cover is ${cover.at(285, 450)}`);
    assert.ok(Object.values(QUADRANTS).every((c) => distance(contain.at(285, 450), c) > 40), `contain is ${contain.at(285, 450)}`);
  });

  test('validate checks device, preset and recipe files and names the wrong field', async (t) => {
    const p = await cleaned(t, project());
    const device = JSON.parse(await readFile(path.join(repo, 'catalog/devices/phone-slim.json'), 'utf8'));
    const write = (name: string, value: unknown) => writeFile(path.join(p.dir, name), JSON.stringify(value));
    device.id = 'my-phone';
    await write('good.json', device);
    device.poses[0].screens[0].capture.viewport.height = 600;
    await write('ratio.json', device);
    device.poses[0].body.width = 'wide';
    await write('bad.json', device);
    await write('other.json', { hello: 1 });
    await write('preset.json', JSON.parse(await readFile(path.join(repo, 'catalog/presets/trio.json'), 'utf8')));
    const run = async (name: string) => cli(['validate', name, '--json'], p.dir);
    const good = JSON.parse((await run('good.json')).stdout);
    assert.deepEqual([good.kind, good.id, good.warnings.length], ['device', 'my-phone', 0]);
    assert.equal(JSON.parse((await run('ratio.json')).stdout).warnings.length, 1);
    assert.equal(JSON.parse((await run('preset.json')).stdout).kind, 'preset');
    const bad = await run('bad.json');
    assert.equal(bad.code, 3);
    assert.match(JSON.parse(bad.stdout).error.message, /width/);
    assert.equal(JSON.parse((await run('other.json')).stdout).error.code, 'E_SCHEMA');
  });

  test('failures have a stable code, an exit status and a next step', async (t) => {
    const p = await cleaned(t, project());
    await writeFile(path.join(p.dir, 'bad.json'), '{ nope');
    await quadrants(path.join(p.dir, 'a.png'), 390, 844);
    const cases: [string[], string, number][] = [
      [['render', '--out', 'o.png', '--device', 'nokia', '--screen', 'a.png'], 'E_NOT_FOUND', 4],
      [['render', '--out', 'o.png', '--screen', 'missing.png'], 'E_NOT_FOUND', 4],
      [['render', '--out', '../o.png', '--screen', 'a.png'], 'E_PATH_SCOPE', 5],
      [['render', '--out', 'o.png', '--screen', 'a.png', '--fit', 'stretch'], 'E_USAGE', 2],
      [['render', '--recipe', 'bad.json', '--out', 'o.png'], 'E_SCHEMA', 3],
      [['render', '--out', 'a.png', '--screen', 'a.png'], 'E_EXISTS', 6],
      [['render', '--nope'], 'E_USAGE', 2],
      [['render', '--out', 'o.png', '--device', 'phone-fold', '--pose', 'book', '--screen', 'a.png'], 'E_UNSUPPORTED', 11],
      [['fetch', 'phone-fold', '--pose', 'book', '--out', 'x'], 'E_UNSUPPORTED', 11],
      [['frobnicate'], 'E_USAGE', 2],
    ];
    await Promise.all(
      cases.map(async ([args, code, status]) => {
        const r = await cli([...args, '--json'], p.dir);
        assert.equal(r.code, status, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
        const { ok, error } = JSON.parse(r.stdout);
        assert.equal(ok, false);
        assert.equal(error.code, code);
        assert.match(r.stderr, new RegExp(`^Error ${code}: `));
        assert.ok(!/\n\s+at /.test(r.stderr), 'stack trace shown');
      }),
    );
    assert.equal(await exists(path.join(p.dir, 'o.png')), false);
  });

  test('list filters and pages', async (t) => {
    const p = await cleaned(t, project());
    const phones = JSON.parse((await cli(['list', '--category', 'phone', '--json'], p.dir)).stdout);
    assert.ok(phones.items.length >= 4 && phones.items.every((d: { category: string }) => d.category === 'phone'));
    const first = JSON.parse((await cli(['list', '--limit', '5', '--json'], p.dir)).stdout);
    const second = JSON.parse((await cli(['list', '--limit', '5', '--offset', String(first.next), '--json'], p.dir)).stdout);
    assert.equal(first.items.length, 5);
    assert.ok(!second.items.some((d: { id: string }) => first.items.some((x: { id: string }) => x.id === d.id)));
    const tent = JSON.parse((await cli(['search', '--pose', 'tent', '--aspect', '2880x1800', '--fidelity', 'measured', '--json'], p.dir)).stdout);
    assert.deepEqual(tent.items.map((d: { id: string }) => d.id), ['laptop-convertible']);
    const named = async (words: string) => JSON.parse((await cli(['search', words, '--json'], p.dir)).stdout);
    for (const [words, ids] of Object.entries({ 'iPhone': ['phone-max', 'phone-standard'], 'iPhone 17 Pro Max': ['phone-max'], 'iPad mini': ['tablet-mini'], 'MacBook Pro 16-inch': ['laptop-studio'], 'dynamic island': ['phone-max', 'phone-standard'], 'Android': ['phone-compact', 'phone-slim'], 'Apple Watch': ['watch-square'], 'iMac': ['desktop-aio'] })) {
      const found = await named(words);
      assert.deepEqual(found.items.map((d: { id: string }) => d.id), ids, words);
      assert.equal(/unbranded/.test(found.note ?? ''), words !== 'dynamic island', words);
    }
    const none = await cli(['list', 'zeppelin'], p.dir);
    assert.equal(none.code, 0);
    assert.match(none.stdout, /No device matches/);
  });

  test('fetch saves a frame that validate and other tools can read', async (t) => {
    const p = await cleaned(t, project());
    const svg = await cli(['fetch', 'phone-slim', '--out', 'assets', '--finish', 'silver'], p.dir);
    assert.equal(svg.code, 0, svg.stderr);
    assert.match(await readFile(path.join(p.dir, 'assets/phone-slim-frame-silver.svg'), 'utf8'), /^<svg /);
    const glb = JSON.parse((await cli(['fetch', 'watch-round', '--format', 'glb', '--out', 'assets', '--json'], p.dir)).stdout);
    const check = await cli(['validate', glb.file.path, '--json'], p.dir);
    assert.equal(check.code, 0, check.stdout);
    assert.equal(JSON.parse(check.stdout).screens[0].uv, 'ok');
  });

  test('every command explains itself', async (t) => {
    const p = await cleaned(t, project());
    const overview = await cli(['--help'], p.dir);
    assert.equal(overview.code, 0);
    const names = [...overview.stdout.matchAll(/^  ([a-z]+)  /gm)].map((m) => m[1]!);
    assert.ok(names.length >= 10, names.join());
    for (const chunk of [names.slice(0, 5), names.slice(5)]) {
      await Promise.all(chunk.map(async (n) => assert.match((await cli([n, '--help'], p.dir)).stdout, /Usage: bezelcraft/, n)));
    }
  });

  test('it works with networking switched off', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 390, 844);
    // Any attempt to open a socket or look up a name ends the process.
    await writeFile(path.join(p.dir, 'offline.mjs'), `import net from 'node:net'; import dns from 'node:dns';\nconst die = () => { console.error('NETWORK USED'); process.exit(99); };\nnet.Socket.prototype.connect = die; dns.lookup = die; globalThis.fetch = die;\n`);
    const env = { NODE_OPTIONS: `--import=${new URL(`file:///${path.join(p.dir, 'offline.mjs').replaceAll('\\', '/').replace(/^\//, '')}`)}` };
    for (const args of [['render', '--screen', 'a.png', '--size', '320', '--out', 'o.png'], ['list'], ['doctor']]) {
      const r = await cli(args, p.dir, env);
      assert.equal(r.code, 0, `${args[0]}: ${r.stdout}${r.stderr}`);
    }
  });
});

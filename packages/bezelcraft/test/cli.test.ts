import assert from 'node:assert/strict';
import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, test } from 'node:test';
import { cli, project, quadrants, repo } from '../../../tests/helpers.ts';

const exists = (p: string) => access(p).then(() => true, () => false);

describe('command line', { concurrency: 3 }, () => {
  test('render writes an image and prints one JSON object', async () => {
    await using p = await project();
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

  test('validate checks device, preset and recipe files and names the wrong field', async () => {
    await using p = await project();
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

  test('failures have a stable code, an exit status and a next step', async () => {
    await using p = await project();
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

  test('list filters and pages', async () => {
    await using p = await project();
    const phones = JSON.parse((await cli(['list', '--category', 'phone', '--json'], p.dir)).stdout);
    assert.ok(phones.items.length >= 4 && phones.items.every((d: { category: string }) => d.category === 'phone'));
    const first = JSON.parse((await cli(['list', '--limit', '5', '--json'], p.dir)).stdout);
    const second = JSON.parse((await cli(['list', '--limit', '5', '--offset', String(first.next), '--json'], p.dir)).stdout);
    assert.equal(first.items.length, 5);
    assert.ok(!second.items.some((d: { id: string }) => first.items.some((x: { id: string }) => x.id === d.id)));
    const none = await cli(['list', 'zeppelin'], p.dir);
    assert.equal(none.code, 0);
    assert.match(none.stdout, /No device matches/);
  });

  test('fetch saves a frame that validate and other tools can read', async () => {
    await using p = await project();
    const svg = await cli(['fetch', 'phone-slim', '--out', 'assets', '--finish', 'silver'], p.dir);
    assert.equal(svg.code, 0, svg.stderr);
    assert.match(await readFile(path.join(p.dir, 'assets/phone-slim-frame-silver.svg'), 'utf8'), /^<svg /);
    const glb = JSON.parse((await cli(['fetch', 'watch-round', '--format', 'glb', '--out', 'assets', '--json'], p.dir)).stdout);
    const check = await cli(['validate', glb.file.path, '--json'], p.dir);
    assert.equal(check.code, 0, check.stdout);
    assert.equal(JSON.parse(check.stdout).screens[0].uv, 'ok');
  });

  test('every command explains itself', async () => {
    await using p = await project();
    const overview = await cli(['--help'], p.dir);
    assert.equal(overview.code, 0);
    const names = [...overview.stdout.matchAll(/^  ([a-z]+)  /gm)].map((m) => m[1]!);
    assert.ok(names.length >= 10, names.join());
    for (const chunk of [names.slice(0, 5), names.slice(5)]) {
      await Promise.all(chunk.map(async (n) => assert.match((await cli([n, '--help'], p.dir)).stdout, /Usage: bezelcraft/, n)));
    }
  });

  test('it works with networking switched off', async () => {
    await using p = await project();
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

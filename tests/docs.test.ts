/** Everything the documentation tells people to type has to work. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, test } from 'node:test';
import { zstdDecompressSync } from 'node:zlib';
import { launch } from '../packages/live/src/browser.ts';
import { cleaned, repo } from './helpers.ts';
import { serve } from './static-server.ts';

const cli = path.join(repo, 'packages/bezelcraft/src/cli/main.ts');
const flags = ['--conditions=bezelcraft-source', '--no-warnings'];
const run = (args: string[], cwd: string) => new Promise<{ code: number; stdout: string; stderr: string }>((ok) => execFile(process.execPath, args, { cwd, maxBuffer: 1 << 26 }, (error, stdout, stderr) => ok({ code: error ? Number(error.code) || 1 : 0, stdout, stderr })));
const listed = async (dir: string) => (await readdir(path.join(repo, dir), { recursive: true })).filter((f) => f.endsWith('.md')).map((f) => `${dir}/${f.replaceAll('\\', '/')}`);
const root = (await readdir(repo)).filter((f) => f.endsWith('.md'));
const files = [...root, 'catalog/README.md', ...['bezelcraft', 'live', 'mcp'].map((p) => `packages/${p}/README.md`), ...(await listed('docs')), ...(await listed('skills')), ...(await listed('.github')), 'assets/LICENSE.md'];
const text = new Map(await Promise.all(files.map(async (f) => [f, await readFile(path.join(repo, f), 'utf8')] as const)));
const hasBrowser = await launch().then(async (b) => (await b.close(), true), () => false);

/** A project like the one the documentation assumes: the demo screenshots under the names it uses. */
async function workspace() {
  const base = path.join(repo, '.cache');
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(path.join(base, 'docs-test-'));
  await Promise.all(['shots', 'mockups', 'catalog/devices', 'examples/screens'].map((d) => mkdir(path.join(dir, d), { recursive: true })));
  const screen = (name: string) => path.join(repo, 'examples/screens', name);
  await Promise.all([
    copyFile(screen('phone-slim.png'), path.join(dir, 'shots/home.png')),
    copyFile(screen('phone-slim.png'), path.join(dir, 'shots/phone.png')),
    copyFile(screen('laptop-thin.png'), path.join(dir, 'shots/desktop.png')),
    copyFile(screen('tablet-11.png'), path.join(dir, 'shots/tablet.png')),
    copyFile(screen('phone-slim.png'), path.join(dir, 'examples/screens/phone-slim.png')),
    copyFile(path.join(repo, 'catalog/devices/phone-slim.json'), path.join(dir, 'catalog/devices/my-device.json')),
    writeFile(path.join(dir, 'mockups/hero.recipe.json'), JSON.stringify({ recipeVersion: 1, preset: 'front', devices: [{ slot: 'device', screen: { src: '../shots/home.png' } }] })),
  ]);
  return { dir, [Symbol.asyncDispose]: () => rm(dir, { recursive: true, force: true, maxRetries: 5 }) };
}

const commands = new Map<string, string>();
for (const [file, body] of text) {
  if (file === 'docs/commands.md' || file.endsWith('references/commands.md')) continue;
  for (const [, line] of body.matchAll(/^\s*(?:npm run bezelcraft -- |npx (?:--no-install )?bezelcraft |bezelcraft )(\S.*)$/gm)) commands.set(line!.trim(), file);
}
const demo = await readFile(path.join(repo, 'apps/gallery/src/components/Demo.astro'), 'utf8');
for (const [, line] of demo.matchAll(/code: 'bezelcraft ([^']+)'/g)) commands.set(line!, 'Demo.astro');

describe('documented commands', { concurrency: 3 }, () => {
  for (const [line, file] of commands) {
    const needsBrowser = /^(live|capture) /.test(line);
    test(`${file}: ${line}`, { skip: needsBrowser && !hasBrowser ? 'Chrome or Edge is not installed' : false }, async (t) => {
      const w = await cleaned(t, workspace());
      let typed = line.replaceAll('--device my-device', '--device phone-slim');
      const site = line.includes('localhost:3000') ? await serve(path.join(repo, 'examples/demo-app')) : undefined;
      try {
        if (site) typed = typed.replace('http://localhost:3000', site.url);
        const args = [...typed.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]!);
        // Capturing writes over a screenshot the example project already has.
        if (args[0] === 'capture') args.push('--overwrite');
        const result = await run([...flags, cli, ...args], w.dir);
        assert.equal(result.code, 0, result.stderr || result.stdout);
        const out = args[args.indexOf('--out') + 1];
        if (args.includes('--out')) assert.ok(await stat(path.join(w.dir, out!)), 'the output exists');
      } finally {
        await site?.close();
      }
    });
  }
});

test('documented recipes and scripts work', async (t) => {
  const w = await cleaned(t, workspace());
  let recipes = 0;
  let scripts = 0;
  for (const [file, body] of text) {
    for (const [, block] of body.matchAll(/```json\n([\s\S]*?)```/g)) {
      const json = JSON.parse(block!) as { recipeVersion?: number };
      if (!json.recipeVersion) continue;
      const name = `mockups/doc-${recipes++}.recipe.json`;
      await writeFile(path.join(w.dir, name), block!);
      const result = await run([...flags, cli, 'render', '--recipe', name, '--out', name.replace('.recipe.json', '.png')], w.dir);
      assert.equal(result.code, 0, `${file}: ${result.stderr}`);
    }
    for (const [, block] of body.matchAll(/```js\n([\s\S]*?)```/g)) {
      const name = `doc-${scripts++}.mjs`;
      await writeFile(path.join(w.dir, name), block!);
      const result = await run([...flags, name], w.dir);
      assert.equal(result.code, 0, `${file}: ${result.stderr}`);
      await rm(path.join(w.dir, 'mockups/home.png'), { force: true });
    }
  }
  assert.ok(recipes >= 2 && scripts >= 3, `${recipes} recipes and ${scripts} scripts`);
});

test('numbers of devices and scenes in the text are the real ones', async () => {
  const { devices, presets } = JSON.parse(await readFile(path.join(repo, 'catalog/registry.json'), 'utf8')) as { devices: object[]; presets: object[] };
  const wrong: string[] = [];
  for (const [file, body] of text) {
    if (file === 'CHANGELOG.md') continue;
    for (const [phrase, n, what] of body.matchAll(/\b(\d+) (?:open |generic |CC0 |unbranded )?(device mockups|device frames|devices|presets|scenes)\b/g)) {
      if (Number(n) !== (/^dev/.test(what!) ? devices : presets).length) wrong.push(`${file}: ${phrase}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('links between documents lead somewhere', async () => {
  const slug = (h: string) => h.trim().toLowerCase().replace(/<[^>]+>|[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-');
  const broken: string[] = [];
  for (const [file, body] of text) {
    const prose = body.replace(/```[\s\S]*?```/g, '');
    const links = [...prose.matchAll(/\]\(([^)\s]+)\)/g), ...prose.matchAll(/(?:href|src|srcset)="([^"]+)"/g)].map((m) => m[1]!);
    for (const link of links) {
      if (/^(https?:|mailto:)/.test(link)) continue;
      const [target, hash] = link.split('#') as [string, string?];
      const full = target ? path.join(repo, path.dirname(file), target) : path.join(repo, file);
      if (!(await stat(full).catch(() => null))) broken.push(`${file} -> ${link}`);
      else if (hash && full.endsWith('.md')) {
        const heads = [...(await readFile(full, 'utf8')).matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1]!));
        if (!heads.includes(hash)) broken.push(`${file} -> ${link} (no such heading)`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test('no file names a folder of the computer it was made on', async () => {
  const found: string[] = [];
  for (const dir of ['assets', 'catalog', 'examples', 'media', 'references', 'schemas']) {
    for (const name of await readdir(path.join(repo, dir), { recursive: true })) {
      const file = path.join(repo, dir, name);
      if (name.startsWith('private') || !(await stat(file)).isFile()) continue;
      const bytes = await readFile(file);
      // Blender packs its files, and keeps the last folder of its file window in them.
      const text = (name.endsWith('.blend') ? zstdDecompressSync(bytes) : bytes).toString('latin1');
      if (/[A-Z]:[\\/]Users[\\/]\w|\/(?:Users|home)\/\w+\/|AppData[\\/]/.test(text)) found.push(`${dir}/${name}`);
    }
  }
  assert.deepEqual(found, []);
});

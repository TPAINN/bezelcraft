// Packs the three packages, installs them in an empty project the way a user would, and renders with them.
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = promisify(execFile);
const npm = (args, cwd) => run('npm', args, { cwd, shell: process.platform === 'win32', maxBuffer: 1 << 26 });
const node = (args, cwd) => run(process.execPath, args, { cwd, maxBuffer: 1 << 26 });
const dir = await mkdtemp(path.join(tmpdir(), 'bezelcraft-pack-'));
const check = (ok, text) => {
  if (!ok) throw new Error(`Failed: ${text}`);
  console.log(`ok  ${text}`);
};
try {
  const packs = await Promise.all(['bezelcraft', 'live', 'mcp'].map(async (name) => {
    const { stdout } = await npm(['pack', '--json', '--pack-destination', dir], path.join(root, 'packages', name));
    const parsed = JSON.parse(stdout);
    const info = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
    const files = info.files.map((f) => f.path);
    check(files.includes('LICENSE') && files.includes('README.md') && files.some((f) => f.startsWith('dist/')), `${info.name} has code, licence and readme (${files.length} files, ${(info.size / 1048576).toFixed(2)} MB packed)`);
    check(!files.some((f) => /(^|\/)(src|test)\/|\.ts$(?<!\.d\.ts)|\.env|\.blend/.test(f)), `${info.name} has no sources, tests or private files`);
    return `./${info.filename}`;
  }));
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'someones-app', private: true, type: 'module' }));
  const started = Date.now();
  await npm(['install', '--no-audit', '--no-fund', '--prefer-offline', ...packs], dir);
  check(true, `installed in ${((Date.now() - started) / 1000).toFixed(1)} s`);

  await mkdir(path.join(dir, 'shots'));
  await copyFile(path.join(root, 'examples/screens/phone-slim.png'), path.join(dir, 'shots/home.png'));
  const cli = path.join(dir, 'node_modules/bezelcraft/dist/cli/main.js');
  for (const preset of ['front', 'hero-phone']) {
    const { stdout } = await node([cli, 'render', '--preset', preset, '--screen', 'shots/home.png', '--out', `mockups/${preset}.png`, '--json'], dir);
    const result = JSON.parse(stdout);
    check(result.ok && (await stat(path.join(dir, `mockups/${preset}.png`))).size > 50_000, `${preset} rendered`);
  }
  await writeFile(path.join(dir, 'use.mjs'), `import { Catalog, frameSvg } from 'bezelcraft';\nimport { renderLive } from 'bezelcraft-live';\nimport { createServer } from 'bezelcraft-mcp';\nconst c = await Catalog.open();\nconst svg = frameSvg(await c.device('phone-slim'), { finish: 'silver' });\nconsole.log(c.registry.devices.length, svg.startsWith('<svg'), typeof renderLive, typeof createServer);\n`);
  const { stdout } = await node(['use.mjs'], dir);
  check(/^\d+ true function function/.test(stdout), `imports work: ${stdout.trim()}`);
  const pkg = JSON.parse(await readFile(path.join(dir, 'node_modules/bezelcraft/package.json'), 'utf8'));
  check(pkg.version === JSON.parse(await readFile(path.join(root, 'packages/bezelcraft/package.json'), 'utf8')).version, 'the tarball was tested, not the clone');
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
}

/**
 * Times the built command from a cold process, the way a user or agent runs it,
 * and prints a Markdown table. Nothing else heavy should run at the same time.
 *   npm run build && npm run benchmark
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'packages/bezelcraft/dist/cli/main.js');
await mkdir(path.join(root, '.cache'), { recursive: true });
const dir = await mkdtemp(path.join(root, '.cache/bench-'));
const rel = (name) => path.relative(root, path.join(dir, name));
// Prints the peak memory of the process as it exits.
const hook = `data:text/javascript,process.on('exit',()=>process.stderr.write('RSS='+process.resourceUsage().maxRSS))`;
const once = (args) => new Promise((ok, no) => {
  const started = performance.now();
  const child = spawn(process.execPath, ['--import', hook, cli, ...args], { cwd: root });
  let err = '';
  child.stderr.on('data', (d) => (err += d));
  child.stdout.resume();
  child.on('close', (code) => (code ? no(new Error(err)) : ok({ s: (performance.now() - started) / 1000, mb: Number(/RSS=(\d+)/.exec(err)[1]) / 1024 })));
});
const RUNS = 5;
const phone = 'examples/screens/phone-slim.png';
const set = ['--screen', 'laptop=examples/screens/laptop-thin.png', '--screen', 'tablet=examples/screens/tablet-11.png', '--screen', `phone=${phone}`];
const jobs = [
  ['List the devices', ['list', '--json']],
  ['One phone, flat, PNG 1600 wide', ['render', '--preset', 'front', '--device', 'phone-slim', '--screen', phone, '--size', '1600x1200', '--out', rel('a.png'), '--overwrite']],
  ['One phone, flat, SVG', ['render', '--preset', 'front', '--device', 'phone-slim', '--screen', phone, '--out', rel('a.svg'), '--overwrite']],
  ['Laptop, tablet and phone, flat', ['render', '--preset', 'responsive', ...set, '--out', rel('b.png'), '--overwrite']],
  ['One phone, studio, 1600 wide', ['render', '--preset', 'hero-phone', '--screen', phone, '--size', '1600x1200', '--out', rel('c.png'), '--overwrite']],
  ['Laptop, tablet and phone, studio', ['render', '--preset', 'trio', ...set, '--out', rel('d.png'), '--overwrite']],
  ['One phone, studio, 3200 wide', ['render', '--preset', 'hero-phone', '--screen', phone, '--size', '3200x2400', '--out', rel('e.png'), '--overwrite']],
];
const median = (a) => a.toSorted((x, y) => x - y)[Math.floor(a.length / 2)];
try {
  await stat(cli);
  console.log(`Machine: ${os.cpus()[0].model.trim()}, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.version()}, Node.js ${process.versions.node}. Median of ${RUNS} runs after one warm-up; each run is a new process.\n`);
  console.log('| Task | Time | Slowest | Peak memory |\n|---|---|---|---|');
  for (const [name, args] of jobs) {
    await once(args);
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await once(args));
    console.log(`| ${name} | ${median(runs.map((r) => r.s)).toFixed(1)} s | ${Math.max(...runs.map((r) => r.s)).toFixed(1)} s | ${Math.round(median(runs.map((r) => r.mb)))} MB |`);
  }
  const skill = await readFile(path.join(root, 'skills/device-mockups/SKILL.md'), 'utf8');
  console.log(`\nSKILL.md is ${skill.length} characters.`);
} finally {
  await rm(dir, { recursive: true, force: true });
}

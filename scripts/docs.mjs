/**
 * Writes the command reference from the CLI's own help text, and the catalogue
 * page and README grid from the registry, so they cannot disagree with the
 * code. Run with --check in CI.
 */
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = promisify(execFile);
const help = async (...args) => (await run(process.execPath, ['--conditions=bezelcraft-source', '--no-warnings', path.join(root, 'packages/bezelcraft/src/cli/main.ts'), ...args])).stdout.trimEnd();
const overview = await help('--help');
const names = [...overview.matchAll(/^  ([a-z]+)  /gm)].map((m) => m[1]);
const pages = await Promise.all(names.map((n) => help(n, '--help')));
const fence = '```';
const body = `# Commands

Generated from \`bezelcraft <command> --help\`. Every command also takes \`--json\`, \`--root <dir>\` and \`--help\`.

${names.map((n, i) => `## ${n}\n\n${fence}text\n${pages[i]}\n${fence}`).join('\n\n')}

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Done |
| 1 | Unexpected error (\`E_INTERNAL\`) |
| 2 | Wrong usage (\`E_USAGE\`) |
| 3 | A file does not match its schema (\`E_SCHEMA\`) |
| 4 | Device, preset or file not found (\`E_NOT_FOUND\`) |
| 5 | Path outside the project (\`E_PATH_SCOPE\`) |
| 6 | Output exists (\`E_EXISTS\`) |
| 7 | Unreadable or unsuitable input (\`E_INPUT\`) |
| 8 | Too large (\`E_LIMIT\`) |
| 9 | Checksum mismatch (\`E_INTEGRITY\`) |
| 10 | Network problem or refused site (\`E_NETWORK\`) |
| 11 | Not supported by this preset or device (\`E_UNSUPPORTED\`) |
| 12 | Optional package or browser missing (\`E_MISSING_OPTIONAL\`) |
| 13 | Validation failed (\`E_VALIDATION\`) |
| 130 | Cancelled (\`E_CANCELLED\`) |
`;
const front = '---\ntitle: Commands\ndescription: Every command, option and exit status.\norder: 4\n---\n\n';
const targets = { 'skills/bezelcraft/references/commands.md': body, 'docs/commands.md': front + body };

// The catalogue page and the README's device grid come from the registry.
const { devices, presets } = JSON.parse(await readFile(path.join(root, 'catalog/registry.json'), 'utf8'));
const GROUPS = [['Phones', 'phone'], ['Foldables', 'foldable'], ['Tablets and e-readers', 'tablet', 'ereader'], ['Laptops', 'laptop'], ['Desktops, monitors and TVs', 'desktop', 'tv'], ['Watches', 'watch'], ['Browser windows', 'browser']];
const anchor = (d) => d.name.toLowerCase().replace(/[^a-z0-9 -]/g, '').replaceAll(' ', '-');
const size = (b) => (b < 1024 ? `${b} B` : `${Math.round(b / 1024)} KB`);
const groups = GROUPS.map(([title, ...cats]) => [title, devices.filter((d) => cats.includes(d.category))]).filter(([, list]) => list.length);
if (groups.flatMap(([, l]) => l).length !== devices.length) throw new Error('A device category is missing from GROUPS in scripts/docs.mjs');
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const WALL = [['Phones and foldables', 'phone', 'foldable'], ['Laptops and desktops', 'laptop', 'desktop'], ['Tablets and e-readers', 'tablet', 'ereader'], ['Watches, TVs and browser windows', 'watch', 'tv', 'browser']];
if (WALL.flatMap(([, ...cats]) => devices.filter((d) => cats.includes(d.category))).length !== devices.length) throw new Error('A device category is missing from WALL in scripts/docs.mjs');
const PER_ROW = 6;
const grid = WALL.map(([title, ...cats]) => {
  const list = cats.flatMap((c) => devices.filter((d) => d.category === c));
  const rows = [];
  for (let i = 0; i < list.length; i += PER_ROW) {
    rows.push(`<tr>\n${list.slice(i, i + PER_ROW).map((d) => `<td align="center"><a href="catalog/README.md#${anchor(d)}"><img src="media/readme/devices/${d.id}.webp" width="112" alt=""><br><sub>${d.name}</sub></a></td>`).join('\n')}\n</tr>`);
  }
  return `**${title}**\n\n<table>\n${rows.join('\n')}\n</table>`;
}).join('\n\n');
targets['catalog/README.md'] = `# Device catalogue

Generated from [\`registry.json\`](registry.json) by \`npm run docs\`. ${count(devices.length, 'device')} and ${count(presets.length, 'preset')}, all original and unbranded.

${groups.map(([title, list]) => `## ${title}

${list.map((d) => {
  const models = d.files.filter((f) => f.role === 'model');
  const web = models.filter((f) => f.compression === 'meshopt');
  const folder = `../assets/devices/${d.id}/${d.version}`;
  return `### ${d.name}

<img src="../media/readme/devices/${d.id}.webp" width="240" alt="${d.name}">

${d.summary}

| | |
|---|---|
| Id | \`${d.id}@${d.version}\` |
| Screen | ${d.screens.map((s) => s.aspectLabel).join(' and ')} |
| Finishes | ${d.finishes.join(', ')} |
| Poses | ${d.poses.map((p) => (d.only3d?.includes(p) ? `${p} (3D camera only)` : p)).join(', ')} |
| Works with | ${d.renderers.map((r) => ({ flat: 'flat scenes', studio: 'studio scenes', live: '3D camera' })[r]).join(', ')} |
| Files | [SVG frames and masks${models.length ? ', GLB models' : ''}](${folder})${web.length ? `. For the web: ${web.map((f) => `${size(f.bytes)}`).join(' and ')}` : ''} |
| Licence | ${d.license}, ${d.attributionRequired ? 'credit required' : 'no credit needed'} |
| Source | [Device file](devices/${d.id}.json) |`;
}).join('\n\n')}`).join('\n\n')}

## Presets

| Preset | Renderer | Screens | What it is |
|---|---|---|---|
${presets.map((p) => `| [\`${p.id}\`](../examples/recipes/${p.id}.recipe.json) | ${p.renderer} | ${p.slots.map((s) => s.id + (s.optional ? ' (optional)' : '')).join(', ')} | ${p.summary} |`).join('\n')}
`;
const readme = await readFile(path.join(root, 'README.md'), 'utf8');
targets['README.md'] = readme.replace(/(<!-- devices:start -->)[\s\S]*(<!-- devices:end -->)/, `$1\n\n${grid}\n\n$2`);

const check = process.argv.includes('--check');
for (const [rel, text] of Object.entries(targets)) {
  const file = path.join(root, rel);
  if (!check) await writeFile(file, text);
  else if ((await readFile(file, 'utf8').catch(() => '')) !== text) {
    console.error(`${rel} is stale. Run: npm run docs`);
    process.exitCode = 1;
  }
}
console.log(`${names.length} commands documented`);

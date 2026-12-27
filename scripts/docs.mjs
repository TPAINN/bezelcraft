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
import { SIDES, WORDS, accuracy } from './measure/status.mjs';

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
const targets = { 'skills/device-mockups/references/commands.md': body, 'docs/commands.md': front + body };

// The catalogue page and the README's device grid come from the registry.
const { devices, presets } = JSON.parse(await readFile(path.join(root, 'catalog/registry.json'), 'utf8'));
const GROUPS = [['Phones', 'phone'], ['Foldables', 'foldable'], ['Tablets and e-readers', 'tablet', 'ereader'], ['Laptops', 'laptop'], ['Desktops, monitors and TVs', 'desktop', 'tv'], ['Watches', 'watch'], ['Browser windows', 'browser']];
const small = (s) => s[0].toLowerCase() + s.slice(1);
const big = (s) => s[0].toUpperCase() + s.slice(1);
const anchor = (d) => d.name.toLowerCase().replace(/[^a-z0-9 -]/g, '').replaceAll(' ', '-');
const size = (b) => (b < 1024 ? `${b} B` : `${Math.round(b / 1024)} KB`);
const groups = GROUPS.map(([title, ...cats]) => [title, devices.filter((d) => cats.includes(d.category))]).filter(([, list]) => list.length);
if (groups.flatMap(([, l]) => l).length !== devices.length) throw new Error('A device category is missing from GROUPS in scripts/docs.mjs');
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const WALL = [['Phones and foldables', 'phone', 'foldable'], ['Laptops and desktops', 'laptop', 'desktop'], ['Tablets and e-readers', 'tablet', 'ereader'], ['Watches, TVs and browser windows', 'watch', 'tv', 'browser']];
if (WALL.flatMap(([, ...cats]) => devices.filter((d) => cats.includes(d.category))).length !== devices.length) throw new Error('A device category is missing from WALL in scripts/docs.mjs');
// Plain linked pictures, because a table row cannot wrap on a phone. The name is drawn into each tile, and is its alternative text.
const grid = WALL.map(([title, ...cats]) => {
  const list = cats.flatMap((c) => devices.filter((d) => d.category === c));
  return `**${title}**\n\n${list.map((d) => `<a href="catalog/README.md#${anchor(d)}"><img src="media/readme/devices/${d.id}.webp" width="112" alt="${d.name}"></a>`).join('\n')}`;
}).join('\n\n');
targets['catalog/README.md'] = `# Device catalogue

Generated from [\`registry.json\`](registry.json) by \`npm run docs\`. ${count(devices.length, 'device')} and ${count(presets.length, 'preset')}, all unbranded.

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

// Accuracy: a summary for everyone, and the full record per device next to its sources.
const status = accuracy(root);
const mm = (v) => (v === 0 ? '0' : v < 0.005 ? 'under 0.01' : v.toFixed(2));
const accuracyPage = await readFile(path.join(root, 'docs/accuracy.md'), 'utf8');
targets['docs/accuracy.md'] = accuracyPage.replace(/(<!-- results:start -->)[\s\S]*(<!-- results:end -->)/, `$1

Measurements within tolerance: ${status.reduce((n, d) => n + d.passed, 0)} of ${status.reduce((n, d) => n + d.checks, 0)}. Physical devices with all four checks passed: ${status.filter((d) => d.complete).length} of ${status.length}.

| Device | Measurements within tolerance | Largest difference from a published size | Allowed | Screen | Every side | Overall |
|---|---|---|---|---|---|---|
${status.map((d) => `| [${d.name}](../references/README.md#${anchor(d)}) | ${d.passed} of ${d.checks} | ${mm(d.worst)} mm | ${d.limit} mm | ${WORDS.screen[d.status.screen]} | ${WORDS.sides[d.status.sides]} | ${d.complete ? 'Passed' : 'Partial'} |`).join('\n')}

$2`).replace(/(<!-- sides:start -->)[\s\S]*(<!-- sides:end -->)/, `$1

${['confirmed', 'estimated', 'unknown'].map((k) => `${WORDS.evidence[k]}: ${status.reduce((n, d) => n + SIDES.filter((s) => d.evidence[s] === k).length, 0)}`).join('. ')}. Sides in total: ${status.length * SIDES.length}.

| Device | ${SIDES.map(big).join(' | ')} |
|---|${SIDES.map(() => '---|').join('')}
${status.map((d) => `| [${d.name}](../references/README.md#${anchor(d)}) | ${SIDES.map((s) => WORDS.evidence[d.evidence[s]]).join(' | ')} |`).join('\n')}

Not known yet:

${status.flatMap((d) => SIDES.filter((s) => d.evidence[s] === 'unknown').map((s) => `- ${d.name}, ${s}: ${small(d.record.sides[s].unknown)}`)).join('\n')}

Estimated, with what is still open:

${status.flatMap((d) => SIDES.filter((s) => d.evidence[s] === 'estimated').map((s) => `- ${d.name}, ${s}: ${small(d.record.sides[s].unknown)}`)).join('\n')}

$2`);
const NAMES = { 'body.width': 'Body width', 'body.height': 'Body height', 'body.depth': 'Body thickness', 'overall.width': 'Overall width', 'overall.height': 'Overall height', 'overall.depth': 'Overall depth', 'head.depth': 'Depth without the stand', 'stand.width': 'Stand width', 'stand.depth': 'Stand depth', 'mount.width': 'Mounting holes, across', 'mount.height': 'Mounting holes, down', 'screen.width': 'Screen width', 'screen.height': 'Screen height', 'screen.length': 'Screen, along the bend', 'screen.curve': 'Screen curve radius', 'screen.top': 'Border above the screen', 'screen.bottom': 'Border below the screen', 'base.width': 'Base width', 'base.depth': 'Base depth', 'closed.thickness': 'Thickness when closed', 'half.depth': 'Thickness of one half', 'hinge.angle': 'Hinge angle', 'screen.aspect': 'Screen proportion', 'screen.picture': 'Picture fills the screen, upright' };
const evidence = { published: 'published', derived: 'worked out', chosen: 'our choice', percent: 'pixels', orientation: 'own check' };
targets['references/README.md'] = `# Reference records

Generated by \`npm run docs\`. What each device was measured against, how close it is, and what nobody knows.

**The devices are unbranded and drawn from scratch. They follow the size and layout of the products named here, but none is an official or exact model**, and no manufacturer had a part in this or approved it. The products are named here only to say where a number comes from. The numbers are facts about size. They do not come under the CC0 licence of the devices, and this folder is not part of the npm packages.

- \`devices/<id>.json\`: the product, its published numbers with source and date, what a source shows of each side, what is unknown, and where ours differs
- \`measured.json\`: the size of the finished 3D model, measured from its triangles by \`scripts/measure.mjs\`
- \`review.json\`: who looked at every side, and when. A review counts only for the exact file that was looked at

No drawing or photo of a manufacturer is stored here. Some drawings carry a notice that forbids republishing them. For numbers read from those, \`measured.json\` says only whether the model is within tolerance.

Each device has a record for its six sides, named as seen by someone who looks at the screen. A laptop is described open: front is the screen, top is the keyboard, back is the outside of the lid. Foldables are described open too.

- **Confirmed**: a source shows this side. Kind, number and order of the parts were compared with ours, and every difference is listed. It does not mean that every distance or shape was measured
- **Estimated**: a source shows only a part of this side, shows it too small, or shows a close relative of the product. The rest follows by eye
- **Unknown**: no source used here shows this side. Ours is a guess

${status.map((d) => {
  const r = d.record;
  const rows = Object.entries(d.details).flatMap(([pose, m]) => m.checks.filter((c) => NAMES[c.id] && c.status !== 'drawing').map((c) => ({ pose, ...c })));
  const drawn = Object.values(d.details).flatMap((m) => m.checks.filter((c) => c.status === 'drawing'));
  const own = Object.values(d.details).flatMap((m) => m.checks.filter((c) => c.status === 'own files'));
  const unit = (c) => (c.id === 'hinge.angle' ? '°' : c.id === 'screen.aspect' ? '' : ' mm');
  const allowed = (c) => (String(c.want).includes('-') ? 'within the range' : c.id === 'screen.aspect' ? '0.2 %' : `${c.tolerance}${unit(c)}`);
  const looks = Object.entries(d.review?.poses ?? {}).flatMap(([pose, list]) => list.map((x) => ({ pose, ...x })));
  const seen = [...new Set(looks.map((x) => `${x.date}, ${x.by}${x.reviewer === 'person' ? '' : x.reviewer === 'ai' ? ' (separate AI)' : ' (self-review)'}: ${x.result === 'pass' ? 'passed' : 'failed'}${x.note ? `. ${x.note}` : ''}`))];
  return `## ${d.name}

\`${d.id}@${d.version}\`. **${d.complete ? 'Passed' : 'Partial'}**: size ${WORDS.size[d.status.size].toLowerCase()}; screen ${WORDS.screen[d.status.screen].toLowerCase()}; every side ${small(WORDS.sides[d.status.sides])}; rights ${WORDS.rights[d.status.rights].toLowerCase()}.

Measured against: ${r.benchmark.product}, ${r.benchmark.year}. Sources: ${r.sources.map((s) => `[${s.title}](${s.url}) (${s.kind}, opened ${s.opened})`).join('; ')}.

| Measure | Reference | Ours | Allowed | Basis |
|---|---|---|---|---|
${rows.filter((c) => c.id !== 'screen.picture').map((c) => `| ${NAMES[c.id]}${d.poses.length > 1 ? `, ${c.pose}` : ''} | ${c.want}${unit(c)} | ${c.got?.toFixed(c.id === 'screen.aspect' ? 4 : 2)}${unit(c)} | ${allowed(c)} | ${evidence[c.status]} |`).join('\n')}
${drawn.length ? `\nFrom the drawing: ${drawn.filter((c) => c.pass).length} of ${drawn.length} readings within tolerance (${[...new Set(drawn.map((c) => c.id.split('.')[0].replace(/\d+$/, '')))].map((x) => ({ body: 'body', screen: 'screen', camera: 'camera', usb: 'port', button: 'buttons', corner: 'corner curve', edge: 'edge curve', overall: 'overall size', dome: 'sensor dome', crown: 'crown', sidebutton: 'side button' })[x] ?? x).join(', ')}).\n` : ''}
The Blender source, the light model and the compressed model were measured too: ${own.filter((c) => c.pass).length} of ${own.length} agree.

| Side | Evidence | What the sources show | Ours leaves out or changes | Still open | Sources |
|---|---|---|---|---|---|
${SIDES.map((s) => [s, r.sides[s]]).map(([s, v]) => `| ${big(s)} | ${WORDS.evidence[v.status]} | ${v.shows ?? ''} | ${v.ours ?? ''} | ${v.unknown ?? ''} | ${v.sources.map((id) => r.sources.find((x) => x.id === id)).map((x) => `[${x.kind}](${x.url})`).join(', ')} |`).join('\n')}

${r.unknown.length ? `Unknown or estimated: ${r.unknown.join(' ')}\n\n` : ''}Ours: ${r.different.join(' ')}

Every side looked at: ${seen.length ? seen.join('; ') : 'not yet'}.`;
}).join('\n\n')}
`;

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

/** Puts the measurements of one model next to its reference record. */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { measure, toOutline } from './model.mjs';

const json = async (file) => JSON.parse(await readFile(file, 'utf8'));

/** Largest error allowed for size: 0.1 mm for what is held in the hand, 0.5 mm for larger devices. */
export const limitFor = (device) => (['laptop', 'desktop', 'tv'].includes(device.category) ? 0.5 : 0.1);
const bent = (pose) => pose.body.kind === 'slab' && (pose.body.crease?.angle ?? 180) < 180;
const modelFile = (root, device, pose, lod, web) => path.join(root, 'assets/devices', device.id, device.version, `${device.poses.length > 1 ? `${pose.id}.` : ''}lod${lod}${web ? '.web' : ''}.glb`);

/** How far another file of the same pose is from the full model: the value that differs most, in millimetres. */
export async function difference(root, id, poseId, { lod = 0, web = false, dump }) {
  const device = await json(path.join(root, `catalog/devices/${id}.json`));
  const pose = device.poses.find((p) => p.id === poseId);
  const other = dump ? path.join(dump, `${id}${device.poses.length > 1 ? `-${poseId}` : ''}.json`) : modelFile(root, device, pose, lod, web);
  const [a, b] = [await measure(modelFile(root, device, pose, 0, false), pose.body.kind, bent(pose)), await measure(other, pose.body.kind, bent(pose))];
  // A light model leaves out small parts, such as openings. Those that are there must match.
  const keys = Object.keys(a.values).filter((k) => (lod ? /^(body|base|lid|head|screen|overall|closed|half)\./.test(k) : true));
  return keys.reduce((worst, k) => { const off = Math.abs(a.values[k] - (b.values[k] ?? Infinity)); return off > worst.off ? { id: k, off } : worst; }, { off: 0 });
}

export async function compareDevice(root, id) {
  const device = await json(path.join(root, `catalog/devices/${id}.json`));
  const ref = await json(path.join(root, `references/devices/${id}.json`));
  const file = path.join(root, 'references/private/drawings.json');
  const secret = existsSync(file) ? (await json(file))[id] : undefined;
  const poses = {};
  for (const pose of device.poses) {
    const model = modelFile(root, device, pose, 0, false);
    const name = path.basename(model);
    const m = await measure(model, pose.body.kind, bent(pose));
    const checks = [];
    const add = (key, got, want, tolerance, status) => {
      const off = got === undefined || want === undefined ? undefined : Math.abs(got - want);
      checks.push({ id: key, got, want, off, tolerance, status, pass: off !== undefined && off <= tolerance + 0.005 });
    };
    for (const [key, r] of Object.entries(ref.poses[pose.id] ?? {})) {
      if (key === 'hinge.angle') add(key, m.hinge, r.deg, r.tolerance, r.status);
      else if (r.min !== undefined) { const got = m.values[key]; checks.push({ id: key, got, want: `${r.min}-${r.max}`, off: Math.max(0, r.min - got, got - r.max), status: r.status, tolerance: 0, pass: got >= r.min && got <= r.max }); }
      else add(key, m.values[key], r.mm, r.tolerance, r.status);
    }
    const d = secret?.[pose.id];
    if (d) {
      for (const [key, r] of Object.entries(d.values)) add(key, m.values[key], r.mm, r.tolerance, 'drawing');
      const worst = (points, outline) => Math.max(...points.map((p) => toOutline(p, outline)));
      if (d.corner) add('corner.curve', worst(d.corner, m.corner), 0, d.cornerTolerance ?? 0.1, 'drawing');
      if (d.screenCorner) add('screen.corner', worst(d.screenCorner, m.screenCorner), 0, 0.1, 'drawing');
      if (d.edge) add('edge.curve', worst(d.edge.map(([h, i]) => [i, h]), m.edge), 0, 0.1, 'drawing');
      (d.buttons ?? []).forEach((b, i) => {
        const near = m.buttons.filter((x) => x.side === b.side).sort((x, y) => Math.abs(x.centre - b.centre) - Math.abs(y.centre - b.centre))[0];
        for (const k of ['centre', 'length', 'width', 'proud']) if (b[k] !== undefined) add(`button${i + 1}.${k}`, near?.[k], b[k], 0.1, 'drawing');
      });
    }
    // The picture must fill the screen, upright and not mirrored, in the right proportion.
    const [w, h] = [m.values['screen.width'], m.values['screen.height']];
    const [pw, ph] = pose === device.poses[0] || !device.poses[1] || pose.screens[0].id === device.poses[0].screens[0].id ? (ref.display.pixels ?? []) : [];
    if (pw) checks.push({ id: 'screen.aspect', got: w / h, want: +(pw / ph).toFixed(4), off: Math.abs(w / h / (pw / ph) - 1) * 100, tolerance: 0.2, status: 'percent', pass: Math.abs(w / h / (pw / ph) - 1) <= 0.002 });
    const { uv, mirrored, right, normal } = m.screen;
    const gap = Math.max(Math.abs(uv.u[0]), Math.abs(1 - uv.u[1]), Math.abs(uv.v[0]), Math.abs(1 - uv.v[1]));
    // Turned by half a circle it is not mirrored, but its right side points left. Seen from the front, x runs to the right.
    const upright = right[0] > 0.3 && normal[2] > 0;
    checks.push({ id: 'screen.picture', got: gap, want: 0, status: 'orientation', tolerance: 0.0002, pass: !mirrored && upright && gap <= 0.0002 });
    poses[pose.id] = { model: name, sha256: createHash('sha256').update(await readFile(model)).digest('hex'), checks, unlisted: Object.fromEntries(Object.entries(m.values).filter(([k]) => !checks.some((c) => c.id === k)).map(([k, x]) => [k, +x.toFixed(2)])), ...(m.hinge === undefined ? {} : { hinge: +m.hinge.toFixed(2) }) };
  }
  return { version: device.version, limit: limitFor(device), poses };
}

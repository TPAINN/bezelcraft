/**
 * Measures a GLB as a stranger would: from its triangles, in millimetres.
 *
 * Nothing here reads the device files. Parts are found by which triangles hang
 * together and by where they sit, so a wrong number in a spec cannot hide.
 */
import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(...a);
const unit = (a) => a.map((v) => v / len(a));
const span = (r) => r[1] - r[0];
const mid = (r) => (r[0] + r[1]) / 2;

/** Extent of points along three axes. */
export function extent(points, axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
  const out = axes.map(() => [Infinity, -Infinity]);
  for (const p of points) axes.forEach((a, i) => { const v = dot(p, a); if (v < out[i][0]) out[i][0] = v; if (v > out[i][1]) out[i][1] = v; });
  return { x: out[0], y: out[1], z: out[2] };
}

/** Convex outline of 2D points, anticlockwise. */
export function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const q of list) { while (h.length > 1 && turn(h.at(-2), h.at(-1), q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(p), ...half(p.reverse())];
}
/** Distance from a point to a closed outline. */
export function toOutline([x, y], poly) {
  let best = Infinity;
  poly.forEach(([x0, y0], i) => {
    const [x1, y1] = poly[(i + 1) % poly.length];
    const [dx, dy] = [x1 - x0, y1 - y0];
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - x0 - t * dx, y - y0 - t * dy));
  });
  return best;
}

export async function load(file) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(file);
  const screens = [];
  const loose = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    const at = (v) => [0, 1, 2].map((i) => 1000 * (m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2] + m[12 + i]));
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const uv = prim.getAttribute('TEXCOORD_0');
      const nor = prim.getAttribute('NORMAL');
      const index = prim.getIndices();
      const count = index ? index.getCount() : pos.getCount();
      const points = Array.from({ length: pos.getCount() }, (_, i) => at(pos.getElement(i, [])));
      const order = Array.from({ length: count }, (_, i) => (index ? index.getScalar(i) : i));
      const material = prim.getMaterial()?.getName() ?? '';
      const part = { node: node.getName(), material, points, order };
      if (node.getName().startsWith('screen_')) screens.push({ ...part, uv: uv && Array.from({ length: uv.getCount() }, (_, i) => uv.getElement(i, [])), normals: nor && Array.from({ length: nor.getCount() }, (_, i) => unit([0, 1, 2].map((k) => { const n = nor.getElement(i, []); return m[k] * n[0] + m[4 + k] * n[1] + m[8 + k] * n[2]; }))) });
      else loose.push(part);
    }
  }
  return { screens, parts: components(loose) };
}

/** The same shape from triangles written by dump_sources.py, without glTF in between. */
export async function loadDump(file) {
  const { parts } = JSON.parse(await readFile(file, 'utf8'));
  const raw = await readFile(file.replace(/\.json$/, '.bin'));
  const bytes = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const rows = (list, n) => Array.from({ length: list.length / n }, (_, i) => Array.from(list.subarray(i * n, i * n + n)));
  const all = parts.map((p) => ({ node: p.node, material: p.material, points: rows(new Float32Array(bytes, ...p.points), 3), order: Array.from(new Uint32Array(bytes, ...p.order)), uv: p.uv && rows(new Float32Array(bytes, ...p.uv), 2) }));
  return { screens: all.filter((p) => p.node.startsWith('screen_')), parts: components(all.filter((p) => !p.node.startsWith('screen_'))) };
}

/** Splits a joined mesh into the pieces that share corners. */
function components(prims) {
  const id = new Map();
  const at = [];
  const parent = [];
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const faces = [];
  for (const { points, order, material } of prims) {
    const local = points.map((p) => {
      const key = p.map((v) => Math.round(v * 500)).join();
      if (!id.has(key)) { id.set(key, at.length); parent.push(at.length); at.push(p); }
      return id.get(key);
    });
    for (let i = 0; i < order.length; i += 3) {
      const t = [local[order[i]], local[order[i + 1]], local[order[i + 2]]];
      parent[find(t[1])] = find(t[0]);
      parent[find(t[2])] = find(t[0]);
      faces.push([t, material]);
    }
  }
  const parts = new Map();
  for (const [t, material] of faces) {
    const root = find(t[0]);
    if (!parts.has(root)) parts.set(root, { ids: new Set(), by: new Map() });
    const p = parts.get(root);
    if (!p.by.has(material)) p.by.set(material, new Set());
    for (const i of t) { p.ids.add(i); p.by.get(material).add(i); }
  }
  return [...parts.values()].map((p) => ({ points: [...p.ids].map((i) => at[i]), of: (name) => [...p.by].filter(([m]) => m.startsWith(name)).flatMap(([, s]) => [...s]).map((i) => at[i]), materials: [...p.by.keys()] }));
}

/** Size, facing and picture coordinates of a screen. A bent one is measured along its surface. */
export function screen(s) {
  const tex = s.uv.map(([u, v]) => [u, 1 - v]); // glTF counts v from the top; count it from the bottom here
  /** Lengths of the surface along a straight line through the picture, piece by piece. */
  const walk = (axis) => {
    const [k, o] = axis === 'u' ? [0, 1] : [1, 0];
    const line = 0.48371;
    const rows = [];
    for (let i = 0; i < s.order.length; i += 3) {
      const t = [0, 1, 2].map((j) => s.order[i + j]);
      const cut = [];
      for (const [p, q] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
        const [x, y] = [tex[p][o] - line, tex[q][o] - line];
        if (x * y >= 0) continue;
        const f = x / (x - y);
        cut.push({ at: tex[p][k] + (tex[q][k] - tex[p][k]) * f, p: s.points[p].map((c, j) => c + (s.points[q][j] - c) * f) });
      }
      if (cut.length !== 2) continue;
      const [lo, hi] = cut[0].at < cut[1].at ? cut : [cut[1], cut[0]];
      const step = sub(hi.p, lo.p);
      if (len(step) < 1e-6) continue;
      const [e, g] = [sub(s.points[t[1]], s.points[t[0]]), sub(s.points[t[2]], s.points[t[0]])];
      const area = (tex[t[1]][0] - tex[t[0]][0]) * (tex[t[2]][1] - tex[t[0]][1]) - (tex[t[2]][0] - tex[t[0]][0]) * (tex[t[1]][1] - tex[t[0]][1]);
      rows.push({ lo: lo.at, hi: hi.at, from: lo.p, to: hi.p, length: len(step), dir: unit(step), n: unit(cross(e, g)), proper: area > 0 });
    }
    return rows.sort((x, y) => x.lo - y.lo);
  };
  const [us, vs] = [walk('u'), walk('v')];
  const total = (rows) => rows.reduce((sum, r) => sum + r.length, 0) / rows.reduce((sum, r) => sum + r.hi - r.lo, 0);
  // A direction comes from a long stretch: a triangle can be so small that rounding turns it.
  const ends = (rows) => {
    const longest = (list) => list.reduce((a, r) => (r.length > a.length ? r : a));
    const a = rows[0].lo;
    const b = rows.at(-1).hi;
    const third = (b - a) / 3;
    return [longest(rows.filter((r) => r.lo < a + third)), longest(rows.filter((r) => r.hi > b - third))];
  };
  const bends = (rows) => { const [a, b] = ends(rows); return dot(a.dir, b.dir) < 0.9999; };
  const bentAlong = bends(us) ? 'u' : bends(vs) ? 'v' : undefined;
  const heading = (rows, bent) => (bent ? ends(rows)[0].dir : unit(sub(rows.at(-1).to, rows[0].from)));
  const face = s.order.reduce((sum, _, i) => { if (i % 3) return sum; const [p, q, r] = [0, 1, 2].map((k) => s.points[s.order[i + k]]); const n = cross(sub(q, p), sub(r, p)); return sum.map((x, k) => x + n[k]); }, [0, 0, 0]);
  const range = (i) => [Math.min(...tex.map((q) => q[i])), Math.max(...tex.map((q) => q[i]))];
  return {
    width: total(us), height: total(vs), bentAlong,
    right: heading(us, bentAlong === 'u'), up: heading(vs, bentAlong === 'v'), normal: unit(face), ends: ends(bentAlong === 'v' ? vs : us),
    uv: { u: range(0), v: range(1) },
    // Front faces that show the picture the right way round have the same turn in both.
    mirrored: us.some((r) => !r.proper),
  };
}

const DARK = 'BZ_Dark';
const overlap = (a, b) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]);

export async function measure(file, kind, fold) {
  const { screens, parts } = await (file.endsWith('.json') ? loadDump : load)(file);
  const s = screens[0];
  const face = screen(s);
  const v = { 'screen.width': face.width, 'screen.height': face.height };
  const info = { screen: { uv: face.uv, mirrored: face.mirrored, normal: face.normal, right: face.right, up: face.up }, buttons: [] };
  const boxes = parts.map((p) => ({ p, b: extent(p.points) }));
  const all = extent([...parts.flatMap((p) => p.points), ...s.points]);
  if (kind === 'slab' && !fold) {
    const bulk = ({ b }) => span(b.x) * span(b.y) * span(b.z);
    const shell = boxes.reduce((a, c) => (bulk(c) > bulk(a) ? c : a));
    const S = shell.b;
    const scr = extent(s.points);
    Object.assign(v, { 'body.width': span(S.x), 'body.height': span(S.y), 'body.depth': span(S.z), 'screen.left': scr.x[0] - S.x[0], 'screen.top': S.y[1] - scr.y[1], 'screen.right': S.x[1] - scr.x[1], 'screen.bottom': scr.y[0] - S.y[0] });
    v['overall.depth'] = span(all.z);
    let [w, h] = [[...S.x], [...S.y]];
    for (const { p, b } of boxes) {
      if (p === shell.p) continue;
      const out = { left: S.x[0] - b.x[0], right: b.x[1] - S.x[1], bottom: S.y[0] - b.y[0], top: b.y[1] - S.y[1] };
      const side = Object.keys(out).find((k) => out[k] > 0.05);
      const along = side && (side === 'left' || side === 'right' ? b.y : b.x);
      if (side && span(b.z) < span(S.z) && span(along) < 0.3 * Math.max(span(S.y), span(S.x)) && overlap(b.z, S.z) > 0) {
        info.buttons.push({ side, centre: side === 'left' || side === 'right' ? S.y[1] - mid(along) : mid(along) - S.x[0], length: span(along), width: span(b.z), proud: out[side], depth: S.z[1] - mid(b.z) });
      } else if (side) { w = [Math.min(w[0], b.x[0]), Math.max(w[1], b.x[1])]; h = [Math.min(h[0], b.y[0]), Math.max(h[1], b.y[1])]; }
    }
    v['overall.width'] = span(w);
    v['overall.height'] = span(h);
    if (info.buttons.length) v['button.depth'] = info.buttons[0].depth;
    const rear = boxes.filter(({ b }) => b.z[0] < S.z[0] - 0.2);
    v['camera.height'] = Math.max(0, S.z[0] - all.z[0]);
    const lenses = rear.filter(({ p }) => p.of('BZ_Lens').length && !p.of('BZ_Glass').length).map(({ b }) => b);
    if (lenses.length) v['camera.lens'] = Math.max(...lenses.map((b) => span(b.x)));
    const under = boxes.filter(({ p, b }) => p !== shell.p && b.y[1] < S.y[0] + 0.2 && b.y[1] > S.y[0] - 0.2 && span(b.x) > 6 && span(b.x) < 11).map(({ b }) => b)[0];
    if (under) Object.assign(v, { 'usb.width': span(under.x), 'usb.height': span(under.z) });
    info.corner = outlineOf(shell.p.points, S);
    info.edge = profileOf(shell.p.points, S);
    info.screenCorner = outlineOf(s.points, scr);
  } else if (kind === 'slab') {
    // A half-folded phone: two flat panels at an angle.
    const [first, last] = face.ends;
    info.hinge = 180 - (Math.acos(Math.min(1, dot(first.n, last.n))) * 180) / Math.PI;
    v['screen.length'] = face.bentAlong === 'v' ? face.height : face.width;
    const axis = face.bentAlong === 'v' ? face.right : face.up;
    const shell = parts.reduce((a, c) => (len(sizes(c.points)) > len(sizes(a.points)) ? c : a));
    v[face.bentAlong === 'v' ? 'body.width' : 'body.height'] = span(extent(shell.points, [axis, axis, axis]).x);
    const depth = [first, last].map((q, i) => {
      // Only points well away from the hinge belong to one panel.
      const along = extent(shell.points, [q.dir, q.dir, q.dir]).x;
      const far = shell.points.filter((p) => (i ? dot(p, q.dir) > along[1] - span(along) * 0.2 : dot(p, q.dir) < along[0] + span(along) * 0.2));
      const local = extent(far, [q.n, q.n, q.n]).x;
      return span(local);
    });
    v['half.depth'] = Math.max(...depth);
  } else if (kind === 'laptop') {
    const lidAxes = [face.right, face.up, face.normal];
    const lid = parts.filter((p) => p.of('BZ_Glass').length > 20).reduce((a, c) => (span(extent(c.points, lidAxes).x) > span(extent(a.points, lidAxes).x) ? c : a));
    const L = extent(lid.points, lidAxes);
    const scr = extent(s.points, lidAxes);
    const pad = parts.find((p) => p.of('BZ_Trackpad').length);
    const tri = pad.of('BZ_Trackpad');
    let up = [0, 1, 0];
    const far = tri.reduce((a, p) => (len(sub(p, tri[0])) > len(sub(a, tri[0])) ? p : a));
    const side = tri.reduce((a, p) => (len(cross(sub(p, tri[0]), sub(far, tri[0]))) > len(cross(sub(a, tri[0]), sub(far, tri[0]))) ? p : a));
    up = unit(cross(sub(far, tri[0]), sub(side, tri[0])));
    const rest = parts.filter((p) => p !== lid);
    const across = [1, 0, 0];
    const back = unit(cross(across, up));
    const axes = [across, back, up];
    const base = rest.reduce((a, c) => (span(extent(c.points, axes).x) * span(extent(c.points, axes).y) > span(extent(a.points, axes).x) * span(extent(a.points, axes).y) ? c : a));
    let B = extent(base.points, axes);
    // The side the keys are on is the top.
    const sign = mid(extent(tri, axes).z) > mid(B.z) ? 1 : -1;
    const T = [across, back, up.map((k) => k * sign)];
    B = extent(base.points, T);
    const feet = rest.filter((p) => p.materials.every((m) => m === DARK)).map((p) => extent(p.points, T)).filter((b) => b.z[1] < B.z[0] + 0.3 && b.z[0] < B.z[0] - 0.2 && b.z[0] > B.z[0] - 6 && b.y[0] > B.y[0] && b.y[1] < B.y[1]);
    const foot = feet.length ? B.z[0] - Math.min(...feet.map((b) => b.z[0])) : 0;
    Object.assign(v, { 'base.width': span(B.x), 'base.depth': span(B.y), 'base.thickness': span(B.z), 'lid.width': span(L.x), 'lid.height': span(L.y), 'lid.thickness': span(L.z), 'feet.height': foot, 'closed.thickness': span(L.z) + span(B.z) + foot, 'screen.left': scr.x[0] - L.x[0], 'screen.top': L.y[1] - scr.y[1], 'screen.bottom': scr.y[0] - L.y[0], 'trackpad.width': span(extent(pad.points, T).x), 'trackpad.depth': span(extent(pad.points, T).y) });
    info.hinge = (Math.acos(dot(face.normal, T[2])) * 180) / Math.PI;
    info.corner = outlineOf(lid.points.map((p) => lidAxes.map((a) => dot(p, a))), L);
  } else if (kind === 'display') {
    const glass = boxes.filter(({ p }) => p.of('BZ_Glass').length > 20);
    const shell = glass.reduce((a, c) => (span(c.b.x) > span(a.b.x) ? c : a));
    const S = shell.b;
    const desk = ({ b }) => b.z[0] > S.z[1] + 15;
    const own = boxes.filter((q) => !desk(q));
    // The stand reaches below the panel; its tilt joint stands out behind the housing and touches the column.
    const bulk = own.reduce((a, c) => (span(c.b.x) * span(c.b.y) * span(c.b.z) > span(a.b.x) * span(a.b.y) * span(a.b.z) ? c : a));
    const legs = own.filter(({ b }) => b.y[0] < S.y[0] - 1);
    const joint = ({ b }) => b.z[0] < Math.min(S.z[0], bulk.b.z[0]) - 1 && legs.some((l) => overlap(l.b.x, b.x) > 0 && overlap(l.b.y, b.y) > 0 && overlap(l.b.z, b.z) > 0);
    const stand = own.filter((q) => legs.includes(q) || joint(q));
    const head = own.filter((q) => !stand.includes(q));
    const A = extent(own.flatMap(({ p }) => p.points));
    const H = extent(head.flatMap(({ p }) => p.points));
    const F = extent(stand.flatMap(({ p }) => p.points));
    const scr = extent(s.points);
    Object.assign(v, { 'body.width': span(S.x), 'body.height': span(S.y), 'head.depth': span(H.z), 'overall.depth': span(A.z), 'overall.height': span(A.y), 'stand.width': span(F.x), 'stand.depth': span(F.z), 'screen.left': scr.x[0] - S.x[0], 'screen.top': S.y[1] - scr.y[1], 'screen.bottom': scr.y[0] - S.y[0] });
    const holes = new Map();
    for (const { b, p } of head) if (p.materials.every((m) => m === DARK) && b.z[1] < S.z[0] + 1 && Math.abs(span(b.x) - span(b.y)) < 0.15 && span(b.x) > 3 && span(b.x) < 9) { const k = span(b.x).toFixed(1); holes.set(k, [...(holes.get(k) ?? []), b]); }
    const four = [...holes.values()].find((h) => h.length === 4);
    if (four) { v['mount.width'] = span([Math.min(...four.map((b) => mid(b.x))), Math.max(...four.map((b) => mid(b.x)))]); v['mount.height'] = span([Math.min(...four.map((b) => mid(b.y))), Math.max(...four.map((b) => mid(b.y)))]); }
    if (face.bentAlong) { v['screen.length'] = face.width; v['screen.curve'] = circle(s.points.map((p) => [p[0], p[2]])); }
    info.corner = outlineOf(shell.p.points, S);
  } else if (kind === 'watch') {
    const shell = boxes.filter(({ p }) => p.of('BZ_Glass').length && p.of('BZ_Body').length).reduce((a, c) => (span(c.b.z) * span(c.b.x) > span(a.b.z) * span(a.b.x) ? c : a));
    const metal = extent([...shell.p.of('BZ_Body'), ...shell.p.of('BZ_Edge')]);
    const S = shell.b;
    const scr = extent(s.points);
    const front = Math.max(S.z[1], scr.z[1]);
    const dome = [...shell.p.of('BZ_Glass'), ...shell.p.of('BZ_Lens')].filter((p) => p[2] < metal.z[0] + 0.01);
    Object.assign(v, { 'body.width': span(metal.x), 'body.height': span(metal.y), 'body.depth': front - metal.z[0], 'overall.depth': front - S.z[0], 'screen.left': scr.x[0] - metal.x[0], 'screen.top': metal.y[1] - scr.y[1] });
    if (dome.length) v['dome.width'] = span(extent(dome).x);
    const side = boxes.filter(({ p, b }) => p !== shell.p && b.x[1] > metal.x[1] + 0.05 && b.x[0] > 0 && overlap(b.z, S.z) > 0 && span(b.y) < span(metal.y) * 0.4);
    const crown = side.reduce((a, c) => (!a || c.b.x[1] > a.b.x[1] ? c : a), undefined);
    if (crown) {
      Object.assign(v, { 'crown.diameter': span(crown.b.y), 'crown.above': mid(crown.b.y) - mid(metal.y), 'crown.proud': crown.b.x[1] - metal.x[1] });
      const button = side.filter((q) => q !== crown && mid(q.b.y) < mid(metal.y) && span(q.b.y) > 4)[0];
      if (button) Object.assign(v, { 'sidebutton.length': span(button.b.y), 'sidebutton.below': mid(metal.y) - mid(button.b.y) });
    }
    info.corner = outlineOf([...shell.p.of('BZ_Body'), ...shell.p.of('BZ_Edge')], metal);
    info.edge = profileOf([...shell.p.of('BZ_Body'), ...shell.p.of('BZ_Edge'), ...shell.p.of('BZ_Glass').filter((p) => p[2] > metal.z[0]), ...s.points], { x: metal.x, z: [metal.z[0], front] });
    info.screenCorner = outlineOf(s.points, scr);
  }
  return { values: v, ...info };
}

const sizes = (points) => { const b = extent(points); return [span(b.x), span(b.y), span(b.z)]; };
/** Front outline, seen from its top right corner: x in from the side, y down from the top. */
const outlineOf = (points, b) => hull(points.map((p) => [p[0], p[1]])).map(([x, y]) => [b.x[1] - x, b.y[1] - y]);
/** Cross-section of the right edge: x in from the side, y up from the middle plane towards the viewer. */
const profileOf = (points, b) => hull(points.map((p) => [p[0], p[2]])).map(([x, z]) => [b.x[1] - x, z - mid(b.z)]);

/** Radius of the circle through points, by least squares. */
function circle(points) {
  let [sx, sy, sxx, syy, sxy, sxz, syz, sz] = [0, 0, 0, 0, 0, 0, 0, 0];
  const n = points.length;
  const [mx, my] = [points.reduce((t, p) => t + p[0], 0) / n, points.reduce((t, p) => t + p[1], 0) / n];
  for (const [x0, y0] of points) { const [x, y] = [x0 - mx, y0 - my]; const z = x * x + y * y; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; sz += z; }
  const det = sxx * syy - sxy * sxy;
  const [a, b] = [(sxz * syy - syz * sxy) / det / 2, (syz * sxx - sxz * sxy) / det / 2];
  return Math.sqrt(sz / n + a * a + b * b);
}

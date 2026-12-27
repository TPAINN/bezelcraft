import type { Body, Device, Finish, Orientation, Pose, Screen } from './schema.ts';
import { BezelError } from './errors.ts';

/**
 * Draws a device from its physical spec. Pure string building: no DOM, no Node.
 * Everything is in millimetres; callers scale by setting a viewBox.
 *
 * A drawing has two parts so a real screenshot can sit between them:
 *   under  the body, bezel and an unlit panel
 *   over   hardware that covers the panel, such as a camera
 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  /** Bottom corner radius when it differs from the top. */
  rb?: number | undefined;
  /** All four radii when they differ: top left, top right, bottom right, bottom left. */
  rs?: readonly [number, number, number, number] | undefined;
  /** How gradually the corners turn, 0 to 1. */
  s?: number | undefined;
}
export interface FrameScreen extends Box {
  id: string;
}
export interface FrameDrawing {
  /** Tight bounds of the drawing, including buttons and stands. */
  bounds: { x: number; y: number; w: number; h: number };
  defs: string;
  under: string;
  over: string;
  screens: FrameScreen[];
  /** Simplified outline used to cast shadows. */
  silhouette: Box[];
  /** Shorter side of the main body; shadows scale from it. */
  unit: number;
}

const n = (value: number) => String(Math.round(value * 1000) / 1000);

/**
 * A corner that turns gradually, as current hardware has: a curve, a shorter arc and
 * a curve. `k` is the length each side gives up. The Blender builder uses the same formula.
 */
function smooth(r: number, s: number, room: number) {
  const soft = r > 0 ? Math.min(s, Math.max(0, room / r - 1)) : 0;
  const [half, turn] = [Math.PI / 4, (Math.PI / 4) * soft];
  const c = r * Math.tan(turn / 2) * Math.cos(turn);
  const d = c * Math.tan(turn);
  const k = (1 + soft) * r;
  const side = Math.sin(half - turn) * r * Math.SQRT2;
  const b = (k - side - c - d) / 3;
  return { r, k, side, a: 2 * b, b, c, d };
}

/** Rounded rectangle markup shared by frames, masks and clip paths. */
export function rr(b: Box, attrs: string): string {
  const r = Math.max(0, Math.min(b.r, b.w / 2, b.h / 2));
  if (b.s || b.rs || (b.rb !== undefined && b.rb !== b.r)) {
    const room = Math.min(b.w, b.h) / 2;
    const list = corners(b).map((k) => smooth(Math.max(0, Math.min(k, room)), b.s ?? 0, room)) as [Corner, Corner, Corner, Corner];
    const [tl, tr, br, bl] = list;
    // Each corner is drawn along (ux, uy) first and leaves along (vx, vy).
    const turn = (q: Corner, ux: number, uy: number, vx: number, vy: number) => {
      if (!q.r) return '';
      const p = (along: number, out: number) => `${n(ux * along + vx * out)} ${n(uy * along + vy * out)}`;
      const arc = `a${n(q.r)} ${n(q.r)} 0 0 1 ${p(q.side, q.side)}`;
      if (!b.s) return arc;
      return `c${p(q.a, 0)} ${p(q.a + q.b, 0)} ${p(q.a + q.b + q.c, q.d)}${arc}c${p(q.d, q.c)} ${p(q.d, q.b + q.c)} ${p(q.d, q.a + q.b + q.c)}`;
    };
    return `<path d="M${n(b.x + tl.k)} ${n(b.y)}H${n(b.x + b.w - tr.k)}${turn(tr, 1, 0, 0, 1)}V${n(b.y + b.h - br.k)}${turn(br, 0, 1, -1, 0)}H${n(b.x + bl.k)}${turn(bl, -1, 0, 0, -1)}V${n(b.y + tl.k)}${turn(tl, 0, -1, 1, 0)}Z" ${attrs}/>`;
  }
  return `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" rx="${n(r)}" ${attrs}/>`;
}
type Corner = ReturnType<typeof smooth>;
const corners = (b: Box): readonly [number, number, number, number] => b.rs ?? [b.r, b.r, b.rb ?? b.r, b.rb ?? b.r];
/** The same outline moved inwards, with a border of even width all the way round. */
const inset = (b: Box, d: number): Box => ({
  x: b.x + d,
  y: b.y + d,
  w: b.w - 2 * d,
  h: b.h - 2 * d,
  r: Math.max(0, b.r - d),
  ...(b.s && b.r > d ? { s: Math.min(1, Math.max(0, ((1 + b.s) * b.r - d) / (b.r - d) - 1)) } : {}),
  ...(b.rb === undefined ? {} : { rb: Math.max(0, b.rb - d) }),
  ...(b.rs ? { rs: b.rs.map((k) => Math.max(0, k - d)) as [number, number, number, number] } : {}),
});
const stops = (list: [number, string, number?][]) =>
  list.map(([o, c, a]) => `<stop offset="${n(o)}" stop-color="${c}"${a === undefined ? '' : ` stop-opacity="${n(a)}"`}/>`).join('');

export function mix(a: string, b: string, t: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
}

function camera(cx: number, cy: number, r: number, uid: string): string {
  return (
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="#040405"/>` +
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.62)}" fill="url(#${uid}-lens)"/>` +
    `<circle cx="${n(cx - r * 0.2)}" cy="${n(cy - r * 0.22)}" r="${n(r * 0.11)}" fill="#fff" fill-opacity=".5"/>`
  );
}
const lensDef = (uid: string) =>
  `<radialGradient id="${uid}-lens" cx=".4" cy=".36" r=".75">${stops([[0, '#27324a'], [0.45, '#10141f'], [1, '#050507']])}</radialGradient>`;

/** The border reaches into the screen: small fillets where it leaves the edge, rounded corners below. */
function notch(c: Extract<Screen['cutouts'][number], { type: 'notch' }>): string {
  const [top, low, f] = [c.cy - c.h / 2 - 0.05, c.cy + c.h / 2, Math.min(1, c.h * 0.16)];
  const [a, b] = [c.cx - c.w / 2, c.cx + c.w / 2];
  return `<path d="M${n(a - f)} ${n(top)}H${n(b + f)}A${n(f)} ${n(f)} 0 0 0 ${n(b)} ${n(top + f)}V${n(low - c.r)}A${n(c.r)} ${n(c.r)} 0 0 1 ${n(b - c.r)} ${n(low)}H${n(a + c.r)}A${n(c.r)} ${n(c.r)} 0 0 1 ${n(a)} ${n(low - c.r)}V${n(top + f)}A${n(f)} ${n(f)} 0 0 0 ${n(a - f)} ${n(top)}Z" fill="#040405"/>`;
}

function cutouts(screen: Screen, uid: string): string {
  return screen.cutouts
    .map((c) =>
      c.type === 'circle'
        ? camera(c.cx, c.cy, c.r, uid)
        : c.type === 'notch'
          ? notch(c) + camera(c.cx + c.camera, c.cy, Math.min(1.5, c.h * 0.2), uid)
          : rr({ x: c.cx - c.w / 2, y: c.cy - c.h / 2, w: c.w, h: c.h, r: c.h / 2 }, 'fill="#040405"') + camera(c.cx + c.w / 2 - c.h / 2, c.cy, c.h * 0.36, uid),
    )
    .join('');
}

const asScreen = (s: Screen): FrameScreen => ({ id: s.id, x: s.rect.x, y: s.rect.y, w: s.rect.w, h: s.rect.h, r: s.radius, ...(s.smoothing ? { s: s.smoothing } : {}), ...(s.radiusBottom === undefined ? {} : { rb: s.radiusBottom }) });

/** The unlit panel, one hair larger than the screenshot so no body colour shows through antialiasing. */
const panel = (s: Screen, colour = '#050506') => rr(inset(asScreen(s), -0.06), `fill="${colour}"`);

/* ------------------------------------------------------------------ slab */

function slab(body: Extract<Body, { kind: 'slab' }>, screens: Screen[], f: Finish, uid: string): FrameDrawing {
  const { spine } = body;
  const R = body.radius;
  // Next to the hinge a closed foldable has squarer corners.
  const outer: Box = { x: 0, y: 0, w: body.width, h: body.height, r: R, s: body.smoothing, ...(spine ? { rs: spine.side === 'left' ? [spine.radius, R, R, spine.radius] : [spine.radius, spine.radius, R, R] } : {}) };
  const glass = inset(outer, body.rim);
  const proud = (b: (typeof body.buttons)[number]) => b.proud ?? 0.55;
  const cover = spine?.out ?? 0.85;
  const hinge = !spine
    ? ''
    : spine.side === 'left'
      ? rr({ x: -cover, y: spine.radius + 0.6, w: cover + 1, h: body.height - 2 * spine.radius - 1.2, r: 0.5 }, `fill="url(#${uid}-spine)"`)
      : rr({ x: spine.radius + 0.6, y: -cover, w: body.width - 2 * spine.radius - 1.2, h: cover + 1, r: 0.5 }, `fill="url(#${uid}-spine)"`);
  const btn = body.buttons
    .filter((b) => proud(b) > 0)
    .map((b) => {
      const vertical = b.side === 'left' || b.side === 'right';
      const out = proud(b);
      const box: Box = vertical
        ? { x: b.side === 'left' ? -out : body.width - 1, y: b.at, w: 1 + out, h: b.length, r: 0.42 }
        : { x: b.at, y: b.side === 'top' ? -out : body.height - 1, w: b.length, h: 1 + out, r: 0.42 };
      return rr(box, `fill="url(#${uid}-btn${vertical ? 'v' : 'h'})"`);
    })
    .join('');

  const rimStops: [number, string][] =
    body.edge === 'flat'
      ? [[0, mix(f.body, f.shade, 0.5)], [0.003, f.light], [0.012, mix(f.body, f.light, 0.35)], [0.5, mix(f.body, f.light, 0.3)], [0.988, mix(f.body, f.light, 0.2)], [0.997, f.light], [1, mix(f.body, f.shade, 0.5)]]
      : [[0, mix(f.shade, '#000000', 0.25)], [0.007, f.body], [0.016, f.light], [0.03, f.body], [0.97, f.body], [0.984, f.light], [0.993, f.body], [1, mix(f.shade, '#000000', 0.25)]];
  const defs =
    `<linearGradient id="${uid}-rim">${stops(rimStops)}</linearGradient>` +
    `<linearGradient id="${uid}-rimv" x2="0" y2="1">${stops([[0, '#ffffff', 0.34], [0.05, '#ffffff', 0], [0.95, '#000000', 0], [1, '#000000', 0.3]])}</linearGradient>` +
    `<linearGradient id="${uid}-btnv" x2="0" y2="1">${stops([[0, f.shade], [0.06, f.light], [0.16, f.body], [0.86, f.body], [1, f.shade]])}</linearGradient>` +
    `<linearGradient id="${uid}-btnh">${stops([[0, f.shade], [0.06, f.light], [0.16, f.body], [0.86, f.body], [1, f.shade]])}</linearGradient>` +
    `<linearGradient id="${uid}-edge" x2="1" y2="1">${stops([[0, '#ffffff', 0.3], [0.3, '#ffffff', 0.06], [0.7, '#ffffff', 0.04], [1, '#ffffff', 0.18]])}</linearGradient>` +
    (spine ? `<linearGradient id="${uid}-spine"${spine.side === 'top' ? ' x2="0" y2="1"' : ''}>${stops([[0, f.shade], [0.18, mix(f.body, f.light, 0.6)], [0.42, f.body], [0.55, mix(f.shade, '#000000', 0.5)], [1, f.shade]])}</linearGradient>` : '') +
    lensDef(uid);

  let under = hinge + btn + rr(outer, `fill="url(#${uid}-rim)"`) + rr(outer, `fill="url(#${uid}-rimv)"`);
  // Antenna breaks: hairlines across the metal, near the corners.
  if (f.metallic > 0.5 && body.rim > 0.6 && body.edge === 'flat') {
    const line = `fill="${mix(f.body, f.shade, 0.4)}"`;
    const y1 = body.radius * (1 + (body.smoothing ?? 0)) + body.height * 0.02;
    const y2 = body.height - y1;
    for (const y of [y1, y2]) for (const x of [0.05, body.width - body.rim - 0.02]) under += `<rect x="${n(x)}" y="${n(y)}" width="${n(body.rim)}" height=".75" ${line}/>`;
  }
  under += rr(inset(outer, body.rim - 0.16), `fill="${mix(f.shade, '#000000', 0.55)}"`);
  under += rr(glass, `fill="${f.bezel}"`);
  under += rr(inset(glass, 0.07), `fill="none" stroke="url(#${uid}-edge)" stroke-width=".14"`);
  if (body.speaker) {
    under += rr({ x: (body.width - body.speaker.w) / 2, y: body.speaker.y === undefined ? body.rim + 0.28 : body.speaker.y - body.speaker.h / 2, w: body.speaker.w, h: body.speaker.h, r: body.speaker.h / 2 }, 'fill="#000" stroke="#fff" stroke-opacity=".09" stroke-width=".07"');
  }
  if (body.key) {
    const top = screens[0]!.rect.y + screens[0]!.rect.h;
    const box: Box = { x: (body.width - body.key.w) / 2, y: body.key.y === undefined ? (top + body.height - body.key.h) / 2 : body.key.y - body.key.h / 2, w: body.key.w, h: body.key.h, r: body.key.h / 2 };
    under += rr(box, `fill="${mix(f.bezel, '#ffffff', 0.05)}" stroke="${mix(f.body, f.bezel, 0.25)}" stroke-width=".3"`);
  }
  // Sensors behind the glass are only just visible.
  for (const d of body.frontDots) under += `<circle cx="${n(d.x)}" cy="${n(d.y)}" r="${n(d.r)}" fill="${mix(f.bezel, '#ffffff', 0.045)}"/>`;
  for (const k of body.grip?.keys ?? []) {
    under += rr({ x: k.x, y: k.y, w: k.w, h: k.h, r: Math.min(k.w, k.h) / 2 }, `fill="${mix(f.bezel, f.light, 0.16)}" stroke="${mix(f.bezel, '#000000', 0.45)}" stroke-width=".28"`);
  }
  if (body.front === 'matte') under += rr(inset(asScreen(screens[0]!), -0.45), `fill="${mix(f.bezel, '#000000', 0.4)}"`);
  under += screens.map((s) => panel(s, body.front === 'matte' ? '#d9d7cf' : undefined)).join('');

  let over = screens.map((s) => cutouts(s, uid)).join('');
  if (body.crease) {
    const { x, y, w, h } = screens[0]!.rect;
    const vertical = body.crease.axis === 'vertical';
    const shade = stops([[0, '#000000', 0], [0.38, '#000000', 0.16], [0.5, '#ffffff', 0.1], [0.62, '#000000', 0.12], [1, '#000000', 0]]);
    const band = vertical ? { x: body.crease.at - 3.2, y, w: 6.4, h } : { x, y: body.crease.at - 3.2, w, h: 6.4 };
    over = `<defs><linearGradient id="${uid}-crease"${vertical ? '' : ' x2="0" y2="1"'}>${shade}</linearGradient></defs>${rr({ ...band, r: 0 }, `fill="url(#${uid}-crease)"`)}` + over;
  }
  const reach = (...sides: string[]) => Math.max(0, ...body.buttons.filter((b) => sides.includes(b.side)).map(proud));
  const ox = Math.max(reach('left', 'right'), spine?.side === 'left' ? cover : 0);
  const oy = Math.max(reach('top', 'bottom'), spine?.side === 'top' ? cover : 0);
  return {
    bounds: { x: -ox, y: -oy, w: body.width + 2 * ox, h: body.height + 2 * oy },
    defs,
    under,
    over,
    screens: screens.map(asScreen),
    silhouette: [outer],
    unit: Math.min(body.width, body.height),
  };
}

/* ---------------------------------------------------------------- laptop */

function laptop(body: Extract<Body, { kind: 'laptop' }>, screens: Screen[], f: Finish, uid: string): FrameDrawing {
  const lid: Box = { x: 0, y: 0, w: body.width, h: body.height, r: body.radius, s: body.smoothing };
  const over = body.width * 0.066;
  const lip = body.baseDepth * 1.02;
  const top = body.height - 0.8;
  const bx = -over;
  const bw = body.width + 2 * over;
  const scoop = body.width * 0.15;
  const defs =
    `<linearGradient id="${uid}-lid" x2="0" y2="1">${stops([[0, f.light], [0.02, f.body], [1, f.shade]])}</linearGradient>` +
    `<linearGradient id="${uid}-deck">${stops([[0, f.shade], [0.018, f.light], [0.05, f.body], [0.5, mix(f.body, f.light, 0.4)], [0.95, f.body], [0.982, f.light], [1, f.shade]])}</linearGradient>` +
    `<linearGradient id="${uid}-deckv" x2="0" y2="1">${stops([[0, '#ffffff', 0.3], [0.1, '#ffffff', 0.05], [0.5, '#000000', 0.02], [0.8, '#000000', 0.26], [1, '#000000', 0.55]])}</linearGradient>` +
    `<linearGradient id="${uid}-scoop">${stops([[0, '#000000', 0.42], [0.09, '#000000', 0.12], [0.91, '#000000', 0.12], [1, '#000000', 0.42]])}</linearGradient>` +
    `<linearGradient id="${uid}-edge" x2="1" y2="1">${stops([[0, '#ffffff', 0.24], [0.35, '#ffffff', 0.04], [1, '#ffffff', 0.12]])}</linearGradient>` +
    lensDef(uid);
  const glass = inset(lid, body.rim);
  const deckPath =
    `M${n(bx)} ${n(top)}H${n(bx + bw)}V${n(top + lip * 0.34)}` +
    `C${n(bx + bw)} ${n(top + lip * 0.78)} ${n(bx + bw - over * 0.5)} ${n(top + lip)} ${n(bx + bw - over * 1.5)} ${n(top + lip)}` +
    `H${n(bx + over * 1.5)}C${n(bx + over * 0.5)} ${n(top + lip)} ${n(bx)} ${n(top + lip * 0.78)} ${n(bx)} ${n(top + lip * 0.34)}Z`;
  const cx = body.width / 2;
  const sh = lip * 0.3;
  const under =
    rr(lid, `fill="url(#${uid}-lid)"`) +
    rr(glass, `fill="${f.bezel}"`) +
    rr(inset(glass, 0.12), `fill="none" stroke="url(#${uid}-edge)" stroke-width=".22"`) +
    (body.camera ? `<circle cx="${n(cx)}" cy="${n((body.rim + screens[0]!.rect.y) / 2)}" r=".85" fill="#0c0e14"/><circle cx="${n(cx)}" cy="${n((body.rim + screens[0]!.rect.y) / 2)}" r=".45" fill="url(#${uid}-lens)"/>` : '') +
    screens.map((s) => panel(s)).join('') +
    `<path d="${deckPath}" fill="url(#${uid}-deck)"/><path d="${deckPath}" fill="url(#${uid}-deckv)"/>` +
    `<path d="M${n(cx - scoop / 2)} ${n(top)}H${n(cx + scoop / 2)}C${n(cx + scoop / 2 - 0.6)} ${n(top + sh)} ${n(cx + scoop / 2 - 2)} ${n(top + sh)} ${n(cx + scoop / 2 - 3.4)} ${n(top + sh)}H${n(cx - scoop / 2 + 3.4)}C${n(cx - scoop / 2 + 2)} ${n(top + sh)} ${n(cx - scoop / 2 + 0.6)} ${n(top + sh)} ${n(cx - scoop / 2)} ${n(top)}Z" fill="url(#${uid}-scoop)"/>` +
    `<rect x="${n(bx)}" y="${n(top)}" width="${n(bw)}" height=".28" fill="#fff" fill-opacity=".38"/>`;
  return {
    bounds: { x: bx, y: 0, w: bw, h: top + lip },
    defs,
    under,
    over: screens.map((s) => cutouts(s, uid)).join(''),
    screens: screens.map(asScreen),
    silhouette: [lid, { x: bx, y: top, w: bw, h: lip, r: lip * 0.5 }],
    unit: body.height,
  };
}

/* --------------------------------------------------------------- display */

function display(body: Extract<Body, { kind: 'display' }>, screens: Screen[], f: Finish, uid: string): FrameDrawing {
  const shell: Box = { x: 0, y: 0, w: body.width, h: body.height, r: body.radius, s: body.smoothing };
  const { stand } = body;
  const cx = body.width / 2;
  const floor = body.height + stand.drop;
  const footH = Math.max(4, Math.min(9, body.width * 0.0085));
  const defs =
    `<linearGradient id="${uid}-shell" x2="0" y2="1">${stops(body.blackFrame ? [[0, '#3a3c42'], [0.012, '#1b1c1f'], [1, '#141517']] : [[0, f.light], [0.012, f.body], [0.97, f.body], [1, f.shade]])}</linearGradient>` +
    `<linearGradient id="${uid}-neck">${stops([[0, f.shade], [0.05, f.light], [0.14, f.body], [0.5, mix(f.body, f.light, 0.55)], [0.86, f.body], [0.95, f.light], [1, f.shade]])}</linearGradient>` +
    `<linearGradient id="${uid}-neckv" x2="0" y2="1">${stops([[0, '#000000', 0.62], [0.32, '#000000', 0.16], [0.82, '#000000', 0], [1, '#000000', 0.3]])}</linearGradient>` +
    `<linearGradient id="${uid}-foot" x2="0" y2="1">${stops([[0, f.light], [0.22, f.body], [1, f.shade]])}</linearGradient>` +
    (body.grille || body.camera ? lensDef(uid) : '') +
    `<linearGradient id="${uid}-edge" x2="1" y2="1">${stops([[0, '#ffffff', 0.22], [0.35, '#ffffff', 0.04], [1, '#ffffff', 0.1]])}</linearGradient>`;
  let base = '';
  let front = '';
  if (body.grille) {
    // Speaker openings across the area below the screen, and a camera above it.
    const s = screens[0]!.rect;
    const w = s.w * 0.985;
    const chin = body.height - s.y - s.h;
    const pitch = 4.2;
    const row = pitch * 0.866;
    const y = s.y + s.h + chin * 0.52 - row * 2.5;
    const x = (body.width - w) / 2;
    front =
      `<pattern id="${uid}-holes" x="${n(x)}" y="${n(y)}" width="${n(pitch)}" height="${n(row * 2)}" patternUnits="userSpaceOnUse"><g fill="${mix(f.bezel, '#ffffff', 0.17)}"><circle cx="${n(pitch / 2)}" cy="${n(row / 2)}" r="1.2"/><circle cx="0" cy="${n(row * 1.5)}" r="1.2"/><circle cx="${n(pitch)}" cy="${n(row * 1.5)}" r="1.2"/></g></pattern>` +
      `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(row * 5)}" fill="url(#${uid}-holes)"/>`;
  }
  if (body.chin) {
    // The glass below the screen has the colour of the body behind it.
    const s = screens[0]!.rect;
    const y = s.y + s.h + s.x - body.rim;
    const r = Math.max(1, body.radius - body.rim);
    front += rr({ x: body.rim, y, w: body.width - 2 * body.rim, h: body.height - body.rim - y, r: 0, rb: r }, `fill="${mix(f.body, '#ffffff', 0.45)}"`);
  }
  if (body.grille || body.camera) {
    const s = screens[0]!.rect;
    front +=
      `<circle cx="${n(cx)}" cy="${n((body.rim + s.y) / 2)}" r="1.5" fill="#0c0e14"/><circle cx="${n(cx)}" cy="${n((body.rim + s.y) / 2)}" r=".8" fill="url(#${uid}-lens)"/>`;
  }
  const silhouette: Box[] = [shell];
  if (stand.type === 'blade' || stand.type === 'column') {
    const nx = cx - stand.neck / 2;
    base =
      `<rect x="${n(nx)}" y="${n(body.height - 4)}" width="${n(stand.neck)}" height="${n(stand.drop + 4 - footH * 0.5)}" fill="url(#${uid}-neck)"/>` +
      `<rect x="${n(nx)}" y="${n(body.height - 4)}" width="${n(stand.neck)}" height="${n(stand.drop + 4 - footH * 0.5)}" fill="url(#${uid}-neckv)"/>` +
      rr({ x: cx - stand.footWidth / 2, y: floor - footH, w: stand.footWidth, h: footH, r: footH * 0.42 }, `fill="url(#${uid}-foot)"`);
    silhouette.push({ x: cx - stand.footWidth / 2, y: floor - footH, w: stand.footWidth, h: footH, r: footH * 0.4 });
  } else if (stand.type === 'sheet') {
    // One bent sheet of metal: an upright behind the panel and a foot of the same width.
    const thick = Math.max(3, stand.neck * 0.5);
    const leg: Box = { x: cx - stand.footWidth / 2, y: body.height - 3, w: stand.footWidth, h: stand.drop + 3 - thick * 0.5, r: 0 };
    const foot: Box = { x: leg.x, y: floor - thick, w: leg.w, h: thick, r: thick * 0.42 };
    base = rr(leg, `fill="url(#${uid}-neck)"`) + rr(leg, `fill="url(#${uid}-neckv)"`) + rr(foot, `fill="url(#${uid}-foot)"`);
    silhouette.push(foot);
  } else if (stand.type === 'plate') {
    const [top, wide] = [stand.neck, stand.neck * 1.12];
    const y0 = body.height - 3;
    const y1 = floor - footH * 0.6;
    const d = `M${n(cx - top / 2)} ${n(y0)}H${n(cx + top / 2)}C${n(cx + top / 2)} ${n((y0 + y1) / 2)} ${n(cx + wide / 2)} ${n((y0 + y1) / 2)} ${n(cx + wide / 2)} ${n(y1)}H${n(cx - wide / 2)}C${n(cx - wide / 2)} ${n((y0 + y1) / 2)} ${n(cx - top / 2)} ${n((y0 + y1) / 2)} ${n(cx - top / 2)} ${n(y0)}Z`;
    const foot: Box = { x: cx - stand.footWidth / 2, y: floor - footH, w: stand.footWidth, h: footH, r: footH * 0.42 };
    base = `<path d="${d}" fill="url(#${uid}-neck)"/><path d="${d}" fill="url(#${uid}-neckv)"/>` + rr(foot, `fill="url(#${uid}-foot)"`);
    silhouette.push({ ...foot, r: footH * 0.4 });
  } else if (stand.type === 'loop') {
    // One round bar: two legs behind the panel and a cross bar on the table.
    const t = stand.neck;
    const [a, b] = [cx - (stand.footWidth - t) / 2, cx + (stand.footWidth - t) / 2];
    const y = floor - t / 2;
    const line = `M${n(a)} ${n(body.height - 3)}V${n(y - 14)}q0 14 14 14H${n(b - 14)}q14 0 14 -14V${n(body.height - 3)}`;
    base =
      `<g fill="none"><path d="${line}" stroke="${mix(f.body, f.shade, 0.7)}" stroke-width="${n(t)}"/><path d="${line}" stroke="${f.body}" stroke-width="${n(t * 0.66)}"/><path d="${line}" stroke="${f.light}" stroke-width="${n(t * 0.22)}"/></g>` +
      [a, b].map((x) => `<rect x="${n(x - t / 2)}" y="${n(body.height - 3)}" width="${n(t)}" height="${n(stand.drop * 0.5)}" fill="url(#${uid}-neckv)"/>`).join('');
    silhouette.push({ x: a - t / 2, y: floor - t, w: b - a + t, h: t, r: t / 2 });
  } else {
    const spread = stand.footWidth / 2;
    for (const s of [-1, 1]) {
      const x = cx + s * spread;
      base +=
        `<path d="M${n(x - stand.neck / 2)} ${n(body.height - 2)}h${n(stand.neck)}l${n(s * stand.drop * 0.42)} ${n(stand.drop + 2)}h${n(-stand.neck)}z" fill="url(#${uid}-foot)"/>`;
    }
  }
  const glass = inset(shell, body.rim);
  return {
    bounds: { x: 0, y: 0, w: body.width, h: floor },
    defs,
    under:
      base +
      rr(shell, `fill="url(#${uid}-shell)"`) +
      rr(glass, `fill="${f.bezel}"`) +
      rr(inset(glass, 0.2), `fill="none" stroke="url(#${uid}-edge)" stroke-width=".4"`) +
      front +
      screens.map((s) => panel(s)).join(''),
    over: '',
    screens: screens.map(asScreen),
    silhouette,
    unit: body.height,
  };
}

/* ----------------------------------------------------------------- watch */

function watch(body: Extract<Body, { kind: 'watch' }>, screens: Screen[], f: Finish, uid: string): FrameDrawing {
  const shell: Box = { x: 0, y: 0, w: body.width, h: body.height, r: body.radius, s: body.smoothing };
  const k = body.controls ?? { crownAt: body.height * 0.115, crownRadius: body.height * 0.085, crownProud: 1.6, buttonAt: -body.height * 0.16, buttonLength: body.height * 0.2 };
  const strap = f.accent ?? '#1b1b1d';
  const sw = body.strapWidth;
  const cx = body.width / 2;
  const tuck = body.height * 0.2;
  const L = body.strapLength;
  const taper = sw * 0.09;
  const defs =
    `<linearGradient id="${uid}-shell" x2="1" y2="1">${stops([[0, f.light], [0.22, f.body], [0.55, mix(f.body, f.shade, 0.5)], [0.8, f.body], [1, f.light]])}</linearGradient>` +
    `<linearGradient id="${uid}-strap">${stops([[0, mix(strap, '#000000', 0.45)], [0.07, strap], [0.3, mix(strap, '#ffffff', 0.08)], [0.7, mix(strap, '#ffffff', 0.05)], [0.93, strap], [1, mix(strap, '#000000', 0.45)]])}</linearGradient>` +
    `<linearGradient id="${uid}-fadeT" x2="0" y2="1">${stops([[0, '#000000', 0.1], [0.6, '#000000', 0], [1, '#000000', 0.55]])}</linearGradient>` +
    `<linearGradient id="${uid}-fadeB" x2="0" y2="1">${stops([[0, '#000000', 0.55], [0.4, '#000000', 0], [1, '#000000', 0.16]])}</linearGradient>` +
    (body.strap === 'stitched' ? `<linearGradient id="${uid}-lug">${stops([[0, f.shade], [0.3, f.light], [0.6, f.body], [1, f.shade]])}</linearGradient>` : '') +
    `<linearGradient id="${uid}-crown" x2="0" y2="1">${stops([[0, f.shade], [0.2, f.light], [0.5, f.body], [1, f.shade]])}</linearGradient>` +
    `<linearGradient id="${uid}-edge" x2="1" y2="1">${stops([[0, '#ffffff', 0.34], [0.35, '#ffffff', 0.04], [1, '#ffffff', 0.16]])}</linearGradient>`;
  // A flared strap widens into the case, without lugs. Same curve as the 3D model.
  const flared = body.strap === 'flared';
  const strapPath = (up: boolean) => {
    const reach = (e: number) => body.height * (up ? 0.5 - e : 0.5 + e);
    const y0 = flared ? reach(0.366) : up ? tuck : body.height - tuck;
    const wide = flared ? sw * 0.71 : sw / 2;
    const [into, outof] = flared
      ? [`Q${n(cx - sw / 2)} ${n(reach(0.4755))} ${n(cx - sw / 2)} ${n(reach(0.585))}`, `L${n(cx + sw / 2)} ${n(reach(0.585))}Q${n(cx + sw / 2)} ${n(reach(0.4755))} ${n(cx + wide)} ${n(y0)}`]
      : ['', `L${n(cx + sw / 2)} ${n(y0)}`];
    const y1 = up ? -L : body.height + L;
    const r = 2.2 * (up ? 1 : -1);
    return `M${n(cx - wide)} ${n(y0)}${into}L${n(cx - sw / 2 + taper)} ${n(y1 + r)}Q${n(cx - sw / 2 + taper)} ${n(y1)} ${n(cx - sw / 2 + taper + 2.2)} ${n(y1)}H${n(cx + sw / 2 - taper - 2.2)}Q${n(cx + sw / 2 - taper)} ${n(y1)} ${n(cx + sw / 2 - taper)} ${n(y1 + r)}${outof}Z`;
  };
  let detail = '';
  if (body.strap === 'stitched') {
    // Lugs on both sides of the strap, and two rows of stitches.
    const lugs = [1, -1]
      .flatMap((up) => [-1, 1].map((s) => {
        const x = cx + s * (sw / 2 + 1.75);
        const [y0, y1] = up > 0 ? [body.height * 0.2, -3.2] : [body.height * 0.8, body.height + 3.2];
        return `<path d="M${n(x - 1.9)} ${n(y0)}L${n(x - 1.45)} ${n(y1 + up)}Q${n(x - 1.4)} ${n(y1)} ${n(x)} ${n(y1)}Q${n(x + 1.4)} ${n(y1)} ${n(x + 1.45)} ${n(y1 + up)}L${n(x + 1.9)} ${n(y0)}Z" fill="url(#${uid}-lug)"/>`;
      }))
      .join('');
    const seam = [-1, 1]
      .flatMap((s) => [[-0.6, -L + 1.6], [body.height + 0.6, body.height + L - 1.6]].map(([a, b]) => `<path d="M${n(cx + s * (sw / 2 - 1.9))} ${n(a!)}L${n(cx + s * (sw / 2 - taper - 1.7))} ${n(b!)}"/>`))
      .join('');
    detail = `<g fill="none" stroke="#cfc7b6" stroke-opacity=".8" stroke-width=".32" stroke-dasharray="1.5 1">${seam}</g>${lugs}`;
  }
  const crownBox: Box = { x: body.width - 1.2, y: body.height / 2 - k.crownAt - k.crownRadius, w: 1.2 + k.crownProud, h: k.crownRadius * 2, r: Math.min(0.6, k.crownProud * 0.45) };
  const sideBtn: Box = { x: body.width - 1, y: body.height / 2 - k.buttonAt - k.buttonLength / 2, w: 1.45, h: k.buttonLength, r: 0.5 };
  // On a round case the button follows the circle, so it is drawn beside the centre and turned into place.
  const round = body.radius > body.width / 2 - 0.5;
  const button = round
    ? `<g transform="rotate(${n((-Math.asin(k.buttonAt / (body.width / 2)) * 180) / Math.PI)} ${n(cx)} ${n(body.height / 2)})">${rr({ ...sideBtn, y: (body.height - k.buttonLength) / 2, w: 1.7 }, `fill="url(#${uid}-crown)"`)}</g>`
    : rr(sideBtn, `fill="url(#${uid}-crown)"`);
  const ridges = Array.from({ length: 6 }, (_, i) => `<rect x="${n(body.width + 0.25)}" y="${n(crownBox.y + 0.7 + (i * (crownBox.h - 1.4)) / 5.5)}" width="${n(Math.max(0.3, k.crownProud - 0.45))}" height=".28" fill="#000" fill-opacity=".34"/>`).join('');
  return {
    bounds: { x: Math.min(0, cx - sw / 2), y: -L, w: Math.max(body.width, sw) + (body.crown ? k.crownProud : 0), h: body.height + 2 * L },
    defs,
    under:
      `<path d="${strapPath(true)}" fill="url(#${uid}-strap)"/><path d="${strapPath(true)}" fill="url(#${uid}-fadeT)"/>` +
      `<path d="${strapPath(false)}" fill="url(#${uid}-strap)"/><path d="${strapPath(false)}" fill="url(#${uid}-fadeB)"/>` +
      detail +
      (body.crown ? rr(crownBox, `fill="url(#${uid}-crown)"`) + ridges + button : '') +
      rr(shell, `fill="url(#${uid}-shell)"`) +
      rr(inset(shell, body.rim * 0.42), `fill="${mix(f.body, f.shade, 0.35)}"`) +
      rr(inset(shell, body.rim), `fill="${f.bezel}"`) +
      rr(inset(shell, body.rim + 0.08), `fill="none" stroke="url(#${uid}-edge)" stroke-width=".18"`) +
      screens.map((s) => panel(s)).join(''),
    over: '',
    screens: screens.map(asScreen),
    silhouette: [shell, { x: cx - sw / 2 + taper / 2, y: -L, w: sw - taper, h: body.height + 2 * L, r: 2 }],
    unit: body.width,
  };
}

/* --------------------------------------------------------------- browser */

function browser(body: Extract<Body, { kind: 'browser' }>, screens: Screen[], f: Finish, uid: string): FrameDrawing {
  const win: Box = { x: 0, y: 0, w: body.width, h: body.height, r: body.radius };
  const t = body.toolbar;
  const ink = f.accent ?? '#8a8a8e';
  const dark = parseInt(f.bezel.slice(1, 3), 16) < 128;
  const cy = t / 2;
  const line = dark ? '#ffffff' : '#000000';
  let controls = '';
  if (body.controls === 'left') {
    for (let i = 0; i < 3; i++) controls += `<circle cx="${n(t * 0.62 + i * t * 0.44)}" cy="${n(cy)}" r="${n(t * 0.125)}" fill="${ink}" fill-opacity="${n(0.62 - i * 0.12)}"/>`;
  } else if (body.controls === 'right') {
    const s = t * 0.13;
    const at = (i: number) => body.width - t * 0.62 - i * t * 0.78;
    controls =
      `<g fill="none" stroke="${ink}" stroke-width="${n(t * 0.032)}" stroke-linecap="round">` +
      `<path d="M${n(at(0) - s)} ${n(cy - s)}l${n(2 * s)} ${n(2 * s)}m0 ${n(-2 * s)}l${n(-2 * s)} ${n(2 * s)}"/>` +
      `<rect x="${n(at(1) - s)}" y="${n(cy - s)}" width="${n(2 * s)}" height="${n(2 * s)}" rx="${n(s * 0.25)}"/>` +
      `<path d="M${n(at(2) - s)} ${n(cy)}h${n(2 * s)}"/></g>`;
  }
  const arrows = (x: number) => {
    const s = t * 0.1;
    return `<g fill="none" stroke="${ink}" stroke-width="${n(t * 0.038)}" stroke-linecap="round" stroke-linejoin="round"><path d="M${n(x + s)} ${n(cy - s * 1.3)}l${n(-s * 1.3)} ${n(s * 1.3)}l${n(s * 1.3)} ${n(s * 1.3)}"/><path stroke-opacity=".45" d="M${n(x + t * 0.5)} ${n(cy - s * 1.3)}l${n(s * 1.3)} ${n(s * 1.3)}l${n(-s * 1.3)} ${n(s * 1.3)}"/></g>`;
  };
  const ax = body.controls === 'left' ? t * 2.15 : t * 0.62;
  const pillW = body.width * 0.4;
  const pill = rr({ x: (body.width - pillW) / 2, y: t * 0.21, w: pillW, h: t * 0.58, r: t * 0.29 }, `fill="${line}" fill-opacity="${dark ? '.085' : '.055'}"`);
  const defs =
    `<clipPath id="${uid}-win">${rr(win, '')}</clipPath>` +
    `<linearGradient id="${uid}-bar" x2="0" y2="1">${stops([[0, mix(f.bezel, '#ffffff', dark ? 0.05 : 0.5)], [1, f.bezel]])}</linearGradient>`;
  return {
    bounds: { x: 0, y: 0, w: body.width, h: body.height },
    defs,
    under:
      `<g clip-path="url(#${uid}-win)"><rect width="${n(body.width)}" height="${n(body.height)}" fill="${f.body}"/>` +
      `<rect width="${n(body.width)}" height="${n(t)}" fill="url(#${uid}-bar)"/></g>` +
      pill + controls + arrows(ax) +
      `<rect y="${n(t - 0.09)}" width="${n(body.width)}" height=".18" fill="${line}" fill-opacity=".1"/>`,
    over: rr(inset(win, 0.07), `fill="none" stroke="${line}" stroke-opacity="${dark ? '.17' : '.13'}" stroke-width=".14"`),
    screens: screens.map(asScreen),
    silhouette: [win],
    unit: Math.min(body.width, body.height),
  };
}

/* ------------------------------------------------------------------- api */

export function resolvePose(device: Device, poseId?: string): Pose {
  if (!poseId) return device.poses[0]!;
  const pose = device.poses.find((p) => p.id === poseId);
  if (!pose) throw new BezelError('E_NOT_FOUND', `${device.id} has no pose "${poseId}"`, { hint: `Available: ${device.poses.map((p) => p.id).join(', ')}` });
  return pose;
}

export function resolveFinish(device: Device, finishId?: string): Finish {
  if (!finishId) return device.finishes[0]!;
  const finish = device.finishes.find((x) => x.id === finishId);
  if (!finish) throw new BezelError('E_NOT_FOUND', `${device.id} has no finish "${finishId}"`, { hint: `Available: ${device.finishes.map((x) => x.id).join(', ')}` });
  return finish;
}

export interface FrameOptions {
  pose?: string | undefined;
  finish?: string | undefined;
  orientation?: Orientation | undefined;
  /** Prefix for gradient ids, so several frames can share one document. */
  uid?: string | undefined;
}

export function naturalOrientation(pose: Pose): Orientation {
  const r = pose.screens[0]!.rect;
  return r.w > r.h ? 'landscape' : 'portrait';
}

/** Whether showing the device this way needs a quarter turn. Refuses what the device does not support. */
export function checkOrientation(device: Device, pose: Pose, wanted?: Orientation): boolean {
  const natural = naturalOrientation(pose);
  if (!wanted || wanted === natural || (device.category === 'watch' && wanted === 'portrait')) return false;
  if (!device.orientations.includes(wanted) || pose.body.kind !== 'slab' || !hasFrame(pose)) {
    throw new BezelError('E_UNSUPPORTED', `${device.id} cannot be shown in ${wanted}`, { hint: `Supported: ${device.orientations.join(', ')}` });
  }
  return true;
}

/** False for poses that only exist in 3D, such as a half-open phone. */
export function hasFrame(pose: Pose): boolean {
  const { body } = pose;
  return !(body.kind === 'slab' && body.crease && body.crease.angle < 180) && !(body.kind === 'laptop' && body.hinge > 180);
}

export function drawFrame(device: Device, options: FrameOptions = {}): FrameDrawing {
  const pose = resolvePose(device, options.pose);
  if (!hasFrame(pose)) {
    throw new BezelError('E_UNSUPPORTED', `${device.id} in pose "${pose.id}" has no flat frame`, {
      hint: `Use a studio preset that contains it or the live renderer. Flat poses: ${device.poses.filter(hasFrame).map((p) => p.id).join(', ')}`,
    });
  }
  const finish = resolveFinish(device, options.finish);
  const uid = options.uid ?? 'bz';
  const { body, screens } = pose;
  const drawing =
    body.kind === 'slab' ? slab(body, screens, finish, uid)
    : body.kind === 'laptop' ? laptop(body, screens, finish, uid)
    : body.kind === 'display' ? display(body, screens, finish, uid)
    : body.kind === 'watch' ? watch(body, screens, finish, uid)
    : browser(body, screens, finish, uid);

  return checkOrientation(device, pose, options.orientation) ? rotateQuarter(drawing) : drawing;
}

/** Turn the device a quarter anticlockwise: its top edge ends up on the left. */
function rotateQuarter(d: FrameDrawing): FrameDrawing {
  const turn = (b: Box): Box => {
    const [tl, tr, br, bl] = corners(b);
    return { x: b.y, y: -(b.x + b.w), w: b.h, h: b.w, r: b.r, s: b.s, ...(b.rs || b.rb !== undefined ? { rs: [tr, br, bl, tl] as const } : {}) };
  };
  const g = (s: string) => (s ? `<g transform="matrix(0 -1 1 0 0 0)">${s}</g>` : '');
  const b = turn({ ...d.bounds, r: 0 });
  return {
    bounds: { x: b.x, y: b.y, w: b.w, h: b.h },
    defs: d.defs,
    under: g(d.under),
    over: g(d.over),
    screens: d.screens.map((s) => ({ ...turn(s), id: s.id })),
    silhouette: d.silhouette.map(turn),
    unit: d.unit,
  };
}

/** A standalone frame with a real hole where the screen is, for direct use on a web page. */
export function frameSvg(device: Device, options: FrameOptions = {}): string {
  const d = drawFrame(device, options);
  const { x, y, w, h } = d.bounds;
  const uid = options.uid ?? 'bz';
  const holes = d.screens.map((s) => rr(s, 'fill="#000"')).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x)} ${n(y)} ${n(w)} ${n(h)}" width="${n(w * 10)}" height="${n(h * 10)}">` +
    `<defs>${d.defs}<mask id="${uid}-hole" maskUnits="userSpaceOnUse" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"><rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="#fff"/>${holes}</mask></defs>` +
    `<g mask="url(#${uid}-hole)">${d.under}</g>${d.over}</svg>\n`
  );
}

/** White where the screenshot shows, transparent elsewhere. */
export function maskSvg(device: Device, options: FrameOptions = {}): string {
  const d = drawFrame(device, options);
  const { x, y, w, h } = d.bounds;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x)} ${n(y)} ${n(w)} ${n(h)}" width="${n(w * 10)}" height="${n(h * 10)}">${d.screens.map((s) => rr(s, 'fill="#fff"')).join('')}</svg>\n`;
}

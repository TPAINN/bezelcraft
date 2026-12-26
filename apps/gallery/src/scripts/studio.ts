/**
 * The device preview. Starts as a plain image. A visitor's screenshot is drawn
 * with canvas (no WebGL needed); three.js and the model load only on request.
 */
import type { FinishColors, Stage } from 'bezelcraft-live/stage';

interface PoseConfig {
  label: string;
  screen: { id: string; aspect: number; viewport: { width: number; height: number } | null };
  demo: string;
  /** Null for poses that exist only in 3D. */
  mask: string | null;
  frames: Record<string, string> | null;
  model: string | null;
  views: Record<string, string>;
}
const host = document.querySelector<HTMLElement>('[data-studio]')!;
const config = JSON.parse(host.dataset.config!) as { id: string; poses: Record<string, PoseConfig>; finishes: Record<string, FinishColors> };
const $ = <T extends HTMLElement>(s: string) => host.querySelector<T>(s);
const still = $<HTMLImageElement>('[data-still]')!;
const flat = $<HTMLCanvasElement>('[data-flat]')!;
const gl = $<HTMLCanvasElement>('[data-gl]')!;
const status = $('[data-status]')!;
const turn = $<HTMLButtonElement>('[data-turn]');
const save = $<HTMLButtonElement>('[data-save]')!;
const zoomTools = $('[data-zoom]')!;
const cli = document.getElementById('cli')!;
const copy = $('[data-command]')!;
const dialog = document.querySelector<HTMLDialogElement>('[data-dialog]')!;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const VIEWS: Record<string, [number, number]> = { angle: [-32, 14], front: [0, 0], back: [158, 8] };

const usual = { pose: Object.keys(config.poses)[0]!, finish: Object.keys(config.finishes)[0]! };
let { pose, finish } = usual;
let mode: 'still' | '2d' | '3d' = 'still';
let shot: ImageBitmap | undefined;
let stage: Stage | undefined;
const now = { yaw: -32, pitch: 14, zoom: 1 };
const goal = { ...now };
let raf = 0;

/** Keep the command in step with what is on show, one unbreakable piece per word. */
function showCommand() {
  // Turned in 3D, or a pose no flat drawing can show: that is the live renderer's job.
  const live = mode === '3d' || !config.poses[pose]!.frames;
  const words = ['bezelcraft', live ? 'live' : 'render', '--device', config.id];
  if (pose !== usual.pose) words.push('--pose', pose);
  if (finish !== usual.finish) words.push('--finish', finish);
  if (live) words.push('--yaw', String(Math.round(((goal.yaw + 540) % 360) - 180)), '--pitch', String(Math.round(goal.pitch)));
  words.push('--screen', 'shot.png', '--out', 'mockup.png');
  const text = words.join(' ');
  if (copy.dataset.copy === text) return;
  copy.dataset.copy = text;
  cli.replaceChildren(...text.split(/( +)/).map((part) => (part.trim() ? Object.assign(document.createElement('span'), { textContent: part }) : part)));
}
const image = (src: string) => new Promise<HTMLImageElement>((ok, fail) => {
  const i = new Image();
  i.onload = () => ok(i);
  i.onerror = () => fail(new Error(`Could not load ${src}`));
  i.src = src;
});
/** Crop to the screen's shape from the top, never stretch. */
function crop(source: ImageBitmap | HTMLImageElement, aspect: number): HTMLCanvasElement {
  const [w, h] = [source.width, source.height];
  const width = Math.min(w, h * aspect);
  const height = Math.min(h, w / aspect);
  const scale = Math.min(1, 2048 / Math.max(width, height));
  const c = document.createElement('canvas');
  c.width = Math.round(width * scale);
  c.height = Math.round(height * scale);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, (w - width) / 2, 0, width, height, 0, 0, c.width, c.height);
  return c;
}
function note() {
  if (!shot) return '';
  const { aspect, viewport } = config.poses[pose]!.screen;
  const off = shot.width / shot.height / aspect;
  const best = viewport ? ` ${viewport.width} × ${viewport.height} fits exactly.` : '';
  if (off > 1.02) return `Your image is ${shot.width} × ${shot.height}, wider than this screen, so the sides are cropped.${best}`;
  if (off < 0.98) return `Your image is ${shot.width} × ${shot.height}, taller than this screen, so the bottom is cropped.${best}`;
  return `Your image is ${shot.width} × ${shot.height} and fits the screen.`;
}

async function drawFlat() {
  const p = config.poses[pose]!;
  if (!p.frames || !p.mask) return load3d().then(() => aim(view()));
  const [frame, mask] = await Promise.all([image(p.frames[finish]!), image(p.mask)]);
  const source = shot ?? (await image(p.demo));
  const scale = 1800 / Math.max(frame.naturalWidth, frame.naturalHeight);
  const [w, h] = [Math.round(frame.naturalWidth * scale), Math.round(frame.naturalHeight * scale)];
  const hole = await bounds(mask, w, h);
  const layer = document.createElement('canvas');
  layer.width = w;
  layer.height = h;
  const l = layer.getContext('2d')!;
  l.drawImage(mask, 0, 0, w, h);
  l.globalCompositeOperation = 'source-in';
  l.imageSmoothingQuality = 'high';
  l.drawImage(crop(source, p.screen.aspect), hole.x - 1, hole.y - 1, hole.w + 2, hole.h + 2);
  flat.width = w;
  flat.height = h;
  const g = flat.getContext('2d')!;
  g.drawImage(layer, 0, 0);
  g.drawImage(frame, 0, 0, w, h);
  show('2d');
}
/** Where the mask is opaque, read from its pixels at the output size. */
async function bounds(mask: HTMLImageElement, w: number, h: number) {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(mask, 0, 0, w, h);
  const { data } = g.getImageData(0, 0, w, h);
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3]! > 127) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function show(next: typeof mode) {
  mode = next;
  still.hidden = next !== 'still';
  flat.hidden = next !== '2d';
  gl.hidden = next !== '3d';
  save.hidden = next === 'still';
  zoomTools.hidden = next !== '3d';
  if (turn) turn.closest('div')!.hidden = next === '3d';
  showCommand();
}

function tick() {
  raf = 0;
  if (!stage || mode !== '3d') return;
  const k = calm.matches ? 1 : 0.2;
  let moving = false;
  for (const key of ['yaw', 'pitch', 'zoom'] as const) {
    const d = goal[key] - now[key];
    if (Math.abs(d) > (key === 'zoom' ? 0.001 : 0.05)) {
      now[key] += d * k;
      moving = true;
    } else now[key] = goal[key];
  }
  const box = gl.parentElement!.getBoundingClientRect();
  const ratio = Math.min(devicePixelRatio, 2);
  const [w, h] = [Math.max(1, Math.round(box.width * ratio)), Math.max(1, Math.round(box.height * ratio))];
  stage.orbit(now.yaw, now.pitch, now.zoom, w / h);
  stage.render(w, h);
  if (moving) request();
  else showCommand();
}
const request = () => void (raf ||= requestAnimationFrame(tick));

async function dress() {
  const p = config.poses[pose]!;
  stage!.finish(config.finishes[finish]!);
  const source = shot ?? (await image(p.demo));
  stage!.setScreen(p.screen.id, crop(source, p.screen.aspect));
  request();
}
async function load3d() {
  const p = config.poses[pose]!;
  if (!p.model) return;
  status.textContent = 'Loading the 3D model…';
  if (turn) turn.disabled = true;
  try {
    const [{ Stage }, glb] = await Promise.all([import('bezelcraft-live/stage'), fetch(p.model).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))]);
    stage ??= new Stage({ canvas: gl, preserve: true });
    await stage.load(glb);
    show('3d');
    await dress();
    status.textContent = shot ? note() : 'Drag to turn it, or use the arrow keys.';
    gl.focus({ preventScroll: true });
  } catch (error) {
    console.error(error);
    stage = undefined;
    turn?.closest('div')?.remove();
    if (shot && config.poses[pose]!.frames) await drawFlat();
    else show('still');
    status.textContent = '3D is not available in this browser. The views and your own screenshot still work.';
  } finally {
    if (turn) turn.disabled = false;
  }
}
const view = () => host.querySelector<HTMLInputElement>('[name=view]:checked')?.value ?? 'front';
function aim(name: string) {
  [goal.yaw, goal.pitch] = VIEWS[name]!;
  goal.zoom = 1;
  // Take the short way round.
  while (now.yaw - goal.yaw > 180) now.yaw -= 360;
  while (now.yaw - goal.yaw < -180) now.yaw += 360;
  request();
}
async function refresh() {
  if (mode === '3d') return load3d();
  if (shot || (mode === '2d' && view() === 'front')) return drawFlat();
  const p = config.poses[pose]!;
  still.src = p.views[view()] ?? p.views.front!;
  still.classList.toggle('whole', pose !== usual.pose);
  show('still');
}
async function use(file: File | undefined) {
  if (!file) return;
  if (!/^image\/(png|jpeg|webp|avif)$/.test(file.type)) return void (status.textContent = `${file.name} is not an image this page can read. Use PNG, JPEG, WebP or AVIF.`);
  if (file.size > 40 * 1048576) return void (status.textContent = `${file.name} is larger than 40 MB. Export a smaller version and try again.`);
  try {
    const next = await createImageBitmap(file);
    shot?.close();
    shot = next;
  } catch {
    return void (status.textContent = `${file.name} could not be opened. It may be damaged.`);
  }
  if (mode === '3d') await dress();
  else await drawFlat();
  status.textContent = note();
}

turn?.addEventListener('click', load3d);
host.addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  if (input.name === 'view') {
    if (mode === '3d') return aim(input.value);
    // A screenshot can only be shown from the front without 3D.
    if (shot && input.value !== 'front' && turn?.isConnected) return load3d().then(() => aim(input.value));
    return refresh();
  }
  if (input.name === 'pose') {
    pose = input.value;
    showCommand();
    return refresh().then(() => void (status.textContent = note()));
  }
  if (input.name === 'ground') {
    for (const el of [box, dialog.querySelector<HTMLElement>('.sheet')!]) el.dataset.ground = input.value;
    return;
  }
  if (input.name === 'finish') {
    finish = input.value;
    showCommand();
    if (mode === '3d') return dress();
    // The still pictures show the default finish, so draw the chosen one.
    const front = host.querySelector<HTMLInputElement>('[name=view][value=front]');
    if (front) front.checked = true;
    return drawFlat();
  }
  if (input.type === 'file') {
    await use(input.files?.[0]);
    input.value = '';
  }
});
/** The picture on show as a transparent PNG. 3D is drawn again at a useful size, whatever the window is. */
async function picture() {
  const source = mode === '3d' ? gl : flat;
  if (mode === '3d') {
    const box = gl.parentElement!.getBoundingClientRect();
    const k = Math.min(4, Math.max(1, 2400 / Math.max(box.width, box.height)));
    stage!.render(Math.round(box.width * k), Math.round(box.height * k));
  }
  const [width, height] = [source.width, source.height];
  const blob = await new Promise<Blob | null>((done) => source.toBlob(done));
  if (mode === '3d') request();
  if (!blob) throw new Error('The browser could not write the picture');
  return { address: URL.createObjectURL(blob), width, height };
}
save.addEventListener('click', async () => {
  const { address, width, height } = await picture();
  const a = Object.assign(document.createElement('a'), { href: address, download: `${config.id}-${mode === '3d' ? '3d' : 'front'}.png` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(address), 10_000);
  status.textContent = `Saved ${a.download}, ${width} × ${height}, with a transparent background.`;
});
$('[data-full]')!.addEventListener('click', async () => {
  const made = mode === 'still' ? { address: still.src, width: still.naturalWidth, height: still.naturalHeight } : await picture();
  const picked = dialog.querySelector<HTMLImageElement>('[data-full-image]')!;
  picked.src = made.address;
  dialog.querySelector('[data-full-size]')!.textContent = `${made.width} × ${made.height} pixels`;
  dialog.addEventListener('close', () => {
    if (made.address.startsWith('blob:')) URL.revokeObjectURL(made.address);
    picked.removeAttribute('src');
  }, { once: true });
  dialog.showModal();
});

const drop = $('[data-drop]')!;
const box = $('[data-stage]')!;
let depth = 0;
box.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  depth++;
  drop.hidden = false;
});
box.addEventListener('dragover', (e) => e.preventDefault());
box.addEventListener('dragleave', () => void (--depth <= 0 && ((depth = 0), (drop.hidden = true))));
box.addEventListener('drop', (e) => {
  e.preventDefault();
  depth = 0;
  drop.hidden = true;
  void use(e.dataTransfer?.files[0]);
});
addEventListener('paste', (e) => void use([...(e.clipboardData?.files ?? [])][0]));

let from: { x: number; y: number; yaw: number; pitch: number } | undefined;
gl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  from = { x: e.clientX, y: e.clientY, yaw: goal.yaw, pitch: goal.pitch };
  gl.setPointerCapture(e.pointerId);
});
gl.addEventListener('pointermove', (e) => {
  if (!from) return;
  goal.yaw = from.yaw - (e.clientX - from.x) * 0.45;
  goal.pitch = Math.max(-35, Math.min(70, from.pitch + (e.clientY - from.y) * 0.3));
  request();
});
for (const type of ['pointerup', 'pointercancel'] as const) gl.addEventListener(type, () => (from = undefined));
const act = (name: string) => {
  if (name === 'in') goal.zoom = Math.min(3, goal.zoom * 1.25);
  if (name === 'out') goal.zoom = Math.max(0.6, goal.zoom / 1.25);
  if (name === 'reset') aim('angle');
  request();
};
zoomTools.addEventListener('click', (e) => act((e.target as HTMLElement).dataset.act ?? ''));
gl.addEventListener('keydown', (e) => {
  const step = e.shiftKey ? 30 : 8;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'ArrowLeft') goal.yaw -= step;
  else if (e.key === 'ArrowRight') goal.yaw += step;
  else if (e.key === 'ArrowUp') goal.pitch = Math.min(70, goal.pitch + step);
  else if (e.key === 'ArrowDown') goal.pitch = Math.max(-35, goal.pitch - step);
  else if (e.key === '+' || e.key === '=') act('in');
  else if (e.key === '-') act('out');
  else if (e.key === '0') act('reset');
  else return;
  e.preventDefault();
  request();
});
new ResizeObserver(() => mode === '3d' && request()).observe(box);

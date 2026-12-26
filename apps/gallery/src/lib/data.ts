import path from 'node:path';
import sharp from 'sharp';
import { Catalog, deviceDetail, drawFrame, type Device, type RegistryDevice } from 'bezelcraft';
import { WORDS, accuracy } from '../../../../scripts/measure/status.mjs';

export const root = path.resolve(process.cwd(), '../..');
export const catalog = await Catalog.open(root);
export const devices = catalog.registry.devices;
export const presets = catalog.registry.presets;

/** Repository address. Empty until the project is published, which hides every link to it. */
export const REPO: string = process.env.REPO_URL ?? '';

export const CATEGORY: Record<string, string> = {
  phone: 'Phones', foldable: 'Foldables', tablet: 'Tablets', laptop: 'Laptops', desktop: 'Desktops and monitors', browser: 'Browser windows', watch: 'Watches', ereader: 'E-readers', tv: 'TVs', handheld: 'Handhelds', accessory: 'Accessories',
};
const ONE: Record<string, string> = { phone: 'Phone', foldable: 'Foldable', tablet: 'Tablet', laptop: 'Laptop', desktop: 'Desktop', browser: 'Browser window', watch: 'Watch', ereader: 'E-reader', tv: 'TV', handheld: 'Handheld', accessory: 'Accessory' };
const ORDER = Object.keys(CATEGORY);
/** Devices of one kind stand together, phones first. */
export const byCategory = [...devices].sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category));
export const categoryName = (id: string) => ONE[id] ?? id;

/** Site-relative address that respects the configured base path. */
export const url = (p: string) => `${import.meta.env.BASE_URL.replace(/\/$/, '')}/${p.replace(/^\//, '')}`;
export const kb = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1_048_576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`);
export const inches = (mm: number) => Math.round((mm / 25.4) * 10) / 10;

/** Smallest model file, the one a web page would load. */
export const modelBytes = (d: RegistryDevice) => {
  const sizes = d.files.filter((f) => f.role === 'model').map((f) => f.bytes);
  return sizes.length ? Math.min(...sizes) : undefined;
};
export const thumb = (d: RegistryDevice) => url(d.files.find((f) => f.role === 'thumbnail')!.path);
export const bounds = (d: Device) => drawFrame(d).bounds;
export const detail = (id: string) => deviceDetail(catalog, id);
export const viewName = (d: RegistryDevice, pose: string, view: string) => `media/views/${d.id}${d.poses.length > 1 ? `-${pose}` : ''}-${view}.webp`;
export const screenName = (d: RegistryDevice, pose: string) => `screens/${d.poses.length > 1 ? `${d.id}-${pose}` : d.id}.png`;

export const sidesName = (d: RegistryDevice, pose: string, turn = false) => `media/sides/${d.id}${d.poses.length > 1 ? `-${pose}` : ''}${turn ? '-turn' : ''}.webp`;

/** Height of the picture with every side. It depends on the shape of the device. */
export const sidesHeight = async (d: RegistryDevice, pose: string) => (await sharp(path.join(root, sidesName(d, pose))).metadata()).height;

const checked = accuracy(root);
/** How close a device is to the size of a real one, in plain words. A device without hardware has none. */
export function closeness(id: string) {
  const a = checked.find((d) => d.id === id);
  if (!a) return undefined;
  const words = WORDS as Record<string, Record<string, string>>;
  const facts: [string, string][] = [
    ['Size', a.current ? `${a.passed} of ${a.checks} measurements within tolerance (${a.limit} mm for sizes)` : 'Not measured at this version'],
    ['Screen', words.screen![a.status.screen]!],
    ['Every side', words.sides![a.status.sides]!],
    ['Result', a.complete ? 'Passed all checks' : 'Partial: at least one check is open'],
  ];
  return { facts, unknown: a.record.unknown as string[], different: a.record.different as string[] };
}

/** What tells one pose of a device apart, in plain words, read from its device file. */
export function traits(p: Device['poses'][number]): [string, string][] {
  const [b, s] = [p.body, p.screens[0]!];
  const out: [string, string][] = [['Screen', `${inches(Math.hypot(s.rect.w, s.rect.h))} inches across, ${Math.round(s.rect.w * 10) / 10} × ${Math.round(s.rect.h * 10) / 10} mm`]];
  if (s.capture) {
    const { viewport: v, deviceScaleFactor: k } = s.capture;
    out.push(['Screenshot size', `${v.width} × ${v.height} at ${k}×, so ${Math.round(v.width * k)} × ${Math.round(v.height * k)} pixels`]);
  }
  if (b.kind === 'browser') return out;
  const thick = b.kind === 'laptop' ? b.lidDepth + b.baseDepth : b.depth;
  const mm = (v: number) => Math.round(v * 10) / 10;
  const feet = b.kind === 'laptop' ? b.feet : 0;
  out.push(['Body', `${mm(b.width)} × ${mm(b.height)} mm, ${mm(thick + feet)} mm ${b.kind === 'laptop' ? 'thick when closed' : b.kind === 'display' ? 'deep without the stand' : 'thick'}`]);
  // A cover screen can stop above its cameras; those are not holes in it.
  const cut = s.cutouts.find((c) => c.cx > s.rect.x && c.cx < s.rect.x + s.rect.w && c.cy > s.rect.y && c.cy < s.rect.y + s.rect.h);
  if (cut) out.push(['Front camera', cut.type === 'circle' ? `A ${Math.round(cut.r * 20) / 10} mm hole in the screen` : `A ${mm(cut.w)} × ${mm(cut.h)} mm ${cut.type} in the screen`]);
  const [one, two] = b.kind === 'slab' ? (b.rearLayout?.lenses ?? []) : [];
  const diagonal = one && two && Math.abs(one.x - two.x) > one.r;
  if (b.kind === 'slab' && b.rearCamera !== 'none') out.push(['Rear cameras', { single: 'One', pair: diagonal ? 'Two, set diagonally in a raised square' : 'Two, one above the other', bar: 'Two in an upright bar', row: 'Two side by side in a raised strip', pill: 'One in a raised strip', stack: 'Three in a raised block', panel: 'Three in a panel across the back' }[b.rearCamera]]);
  return out;
}

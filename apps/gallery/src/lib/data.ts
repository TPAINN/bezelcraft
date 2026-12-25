import path from 'node:path';
import { Catalog, deviceDetail, drawFrame, type Device, type RegistryDevice } from 'bezelcraft';

export const root = path.resolve(process.cwd(), '../..');
export const catalog = await Catalog.open(root);
export const devices = catalog.registry.devices;
export const presets = catalog.registry.presets;

/** Repository address. Empty until the project is published, which hides every link to it. */
export const REPO: string = process.env.REPO_URL ?? '';

export const CATEGORY: Record<string, string> = {
  phone: 'Phones', foldable: 'Foldables', tablet: 'Tablets', laptop: 'Laptops', desktop: 'Monitors', browser: 'Browser windows', watch: 'Watches', ereader: 'E-readers', tv: 'TVs', handheld: 'Handhelds', accessory: 'Accessories',
};
const ONE: Record<string, string> = { phone: 'Phone', foldable: 'Foldable', tablet: 'Tablet', laptop: 'Laptop', desktop: 'Monitor', browser: 'Browser window', watch: 'Watch', ereader: 'E-reader', tv: 'TV', handheld: 'Handheld', accessory: 'Accessory' };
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

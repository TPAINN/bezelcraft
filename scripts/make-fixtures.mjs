/** Calibration charts: any stretch, mirror, flip, crop or colour error is visible and measurable. */
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';

/** Corner patches: top-left red, top-right green, bottom-right blue, bottom-left yellow. */
export function chartSvg(w, h) {
  const c = Math.round(Math.min(w, h) / 10);
  let cells = '';
  for (let y = 0; y * c < h; y++) for (let x = 0; x * c < w; x++) cells += `<rect x="${x * c}" y="${y * c}" width="${c}" height="${c}" fill="${(x + y) % 2 ? '#e8e8e8' : '#ffffff'}"/>`;
  const p = c * 2;
  const s = Math.min(w, h);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${cells}
  <rect width="${p}" height="${p}" fill="#ff0000"/><rect x="${w - p}" width="${p}" height="${p}" fill="#00ff00"/>
  <rect x="${w - p}" y="${h - p}" width="${p}" height="${p}" fill="#0000ff"/><rect y="${h - p}" width="${p}" height="${p}" fill="#ffff00"/>
  <circle cx="${w / 2}" cy="${h / 2}" r="${s * 0.3}" fill="none" stroke="#111" stroke-width="${s / 100}"/>
  <path d="M${w / 2 - s * 0.1} ${h / 2 + s * 0.18}V${h / 2 - s * 0.18}H${w / 2 + s * 0.12}M${w / 2 - s * 0.1} ${h / 2 - s * 0.01}H${w / 2 + s * 0.06}" fill="none" stroke="#111" stroke-width="${s / 22}"/>
  <path d="M0 ${h / 2}H${w}M${w / 2} 0V${h}" stroke="#ff00ff" stroke-width="${Math.max(1, s / 400)}"/></svg>`;
}
if (import.meta.main) {
  await mkdir('tests/fixtures', { recursive: true });
  for (const [name, w, h] of [['chart-phone', 1170, 2535], ['chart-tablet', 1640, 2460], ['chart-laptop', 2880, 1800], ['chart-landscape', 2535, 1170]]) {
    await sharp(Buffer.from(chartSvg(w, h))).png({ compressionLevel: 9, palette: true }).toFile(`tests/fixtures/${name}.png`);
  }
}

import { BezelError } from './errors.ts';
import type { TextLayer } from './schema.ts';

/** The subset of opentype.js that text layout needs; injected so core stays dependency-free. */
export interface FontLike {
  unitsPerEm: number;
  getPath(text: string, x: number, y: number, size: number, options?: object): { toPathData(options?: object): string };
  getAdvanceWidth(text: string, size: number, options?: object): number;
  /** 0 means the font has no such character. */
  charToGlyphIndex(char: string): number | null;
}

export interface TextDefaults {
  x: number;
  y: number;
  align: 'left' | 'center' | 'right';
  color: string;
}

/** Text becomes outlines from a bundled font, so output never depends on installed fonts. */
export function textToSvg(layer: TextLayer, font: FontLike, W: number, H: number, defaults: TextDefaults): string {
  const missing = [...new Set(layer.text)].filter((c) => !/\s/.test(c) && !font.charToGlyphIndex(c));
  if (missing.length) {
    throw new BezelError('E_INPUT', `The bundled font has no ${missing.length > 1 ? 'characters' : 'character'} ${missing.slice(0, 8).map((c) => `"${c}"`).join(', ')}`, {
      hint: 'It covers Latin letters. Leave the headline out and add it in your design tool.',
    });
  }
  const size = layer.size * H;
  const options = { letterSpacing: layer.tracking, kerning: true };
  const limit = layer.maxWidth * W;
  const lines: string[] = [];
  for (const paragraph of layer.text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.getAdvanceWidth(next, size, options) > limit) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  const align = layer.align ?? defaults.align;
  const x = (layer.x ?? defaults.x) * W;
  let y = (layer.y ?? defaults.y) * H;
  let d = '';
  for (const line of lines) {
    const width = font.getAdvanceWidth(line, size, options) - layer.tracking * size;
    const left = align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
    d += font.getPath(line, left, y, size, options).toPathData({ decimalPlaces: 2, flipY: false });
    y += size * layer.lineHeight;
  }
  return `<path d="${d}" fill="${layer.color ?? defaults.color}"/>`;
}

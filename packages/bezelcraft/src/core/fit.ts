import type { Fit, Focus } from './schema.ts';
import { BezelError } from './errors.ts';

export interface FitResult {
  /** Region of the screenshot that is shown, in source pixels. */
  crop: { x: number; y: number; w: number; h: number };
  /** Where that region lands on the screen, as fractions of the screen. */
  inner: { x: number; y: number; w: number; h: number };
  /** Share of the screenshot that is cut off, 0..1. */
  cropped: number;
  /** Share of the screen left as padding, 0..1. */
  padded: number;
}

/** Screenshots are never stretched. `exact` tolerates 1% so rounding does not fail a correct capture. */
export const EXACT_TOLERANCE = 0.01;

export function fitScreenshot(sw: number, sh: number, targetAspect: number, fit: Fit, focus: Focus): FitResult {
  const aspect = sw / sh;
  const drift = Math.abs(aspect / targetAspect - 1);
  if (fit === 'exact' && drift > EXACT_TOLERANCE) {
    throw new BezelError('E_INPUT', `Screenshot is ${sw}x${sh} (ratio ${aspect.toFixed(3)}), but the screen needs ratio ${targetAspect.toFixed(3)}`, {
      hint: 'Capture at the viewport shown by `bezelcraft inspect`, or use fit "cover" or "contain".',
      details: { screenshotAspect: aspect, screenAspect: targetAspect },
    });
  }
  const along = (free: number, start: Focus, end: Focus) => (focus === start ? 0 : focus === end ? free : free / 2);
  if (fit === 'contain') {
    const w = aspect > targetAspect ? 1 : aspect / targetAspect;
    const h = aspect > targetAspect ? targetAspect / aspect : 1;
    return {
      crop: { x: 0, y: 0, w: sw, h: sh },
      inner: { x: along(1 - w, 'left', 'right'), y: along(1 - h, 'top', 'bottom'), w, h },
      cropped: 0,
      padded: 1 - w * h,
    };
  }
  const w = aspect > targetAspect ? sh * targetAspect : sw;
  const h = aspect > targetAspect ? sh : sw / targetAspect;
  return {
    crop: { x: along(sw - w, 'left', 'right'), y: along(sh - h, 'top', 'bottom'), w, h },
    inner: { x: 0, y: 0, w: 1, h: 1 },
    cropped: 1 - (w * h) / (sw * sh),
    padded: 0,
  };
}

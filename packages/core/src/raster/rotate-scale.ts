import { MotifError } from "../errors";
import type { PixelGrid } from "../ops/op";
import { blankLike } from "../sprite/color-mode";

export interface RotateScaleOptions {
  /** Degrees, clockwise on screen (y grows down). */
  angle: number;
  /** 1 keeps the size. Negative values are refused; flip separately. */
  scaleX?: number;
  scaleY?: number;
  /**
   * Smooth edges: the pixels are first enlarged 8 times with Scale2x, which rounds
   * diagonal steps, then sampled. Keeps pixel art from going jagged when turned. Defaults
   * to true.
   */
  smooth?: boolean;
}

export const MAX_TRANSFORM_SCALE = 16;
const SMOOTH_FACTOR = 8;

/**
 * Scale2x (EPX): each pixel becomes four, and a corner takes a neighbour's value where two
 * neighbours that meet there agree, so diagonal edges stay lines instead of growing steps.
 * Works on any values, since it only compares them.
 */
export function scale2x(grid: PixelGrid): PixelGrid {
  const { width, height, pixels } = grid;
  const outWidth = width * 2;
  const out = blankLike(pixels, pixels.length * 4);
  const at = (x: number, y: number, fallback: number): number =>
    x < 0 || y < 0 || x >= width || y >= height
      ? fallback
      : pixels[y * width + x];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = pixels[y * width + x];
      const a = at(x, y - 1, p);
      const b = at(x + 1, y, p);
      const c = at(x - 1, y, p);
      const d = at(x, y + 1, p);
      const top = 2 * y * outWidth + 2 * x;
      const bottom = top + outWidth;
      out[top] = c === a && c !== d && a !== b ? a : p;
      out[top + 1] = a === b && a !== c && b !== d ? b : p;
      out[bottom] = d === c && d !== b && c !== a ? c : p;
      out[bottom + 1] = b === d && b !== a && d !== c ? d : p;
    }
  }
  return { width: outWidth, height: height * 2, pixels: out };
}

function requireOptions(options: RotateScaleOptions): {
  angle: number;
  scaleX: number;
  scaleY: number;
} {
  const scaleX = options.scaleX ?? 1;
  const scaleY = options.scaleY ?? 1;
  if (!Number.isFinite(options.angle)) {
    throw new MotifError(
      "invalid_argument",
      `angle must be a number of degrees; got ${options.angle}.`,
    );
  }
  for (const [name, value] of [
    ["scaleX", scaleX],
    ["scaleY", scaleY],
  ] as const) {
    if (!(value > 0 && value <= MAX_TRANSFORM_SCALE)) {
      throw new MotifError(
        "invalid_argument",
        `${name} must be above 0 and at most ${MAX_TRANSFORM_SCALE}; got ${value}.`,
      );
    }
  }
  return { angle: options.angle, scaleX, scaleY };
}

/** Values within this of a whole number count as whole, so 90° turns land exactly. */
const EPSILON = 1e-6;

function snap(value: number): number {
  const rounded = Math.round(value);
  return Math.abs(value - rounded) < EPSILON ? rounded : value;
}

/**
 * Rotates and scales a grid about its centre. The result is just big enough to hold the
 * turned shape, and `offset` is where its top-left sits relative to the original's, so
 * the centre stays put. Each pixel takes the colour under its centre (no blending), so the
 * colours stay the sprite's own.
 */
export function rotateScaleGrid(
  grid: PixelGrid,
  options: RotateScaleOptions,
): { grid: PixelGrid; offset: { x: number; y: number } } {
  const { angle, scaleX, scaleY } = requireOptions(options);
  const radians = (angle * Math.PI) / 180;
  const cos = snap(Math.cos(radians));
  const sin = snap(Math.sin(radians));
  const { width, height } = grid;
  // Corners of the scaled, turned shape around the centre.
  const halfWidth = (width * scaleX) / 2;
  const halfHeight = (height * scaleY) / 2;
  const extentX = Math.abs(halfWidth * cos) + Math.abs(halfHeight * sin);
  const extentY = Math.abs(halfWidth * sin) + Math.abs(halfHeight * cos);
  const outWidth = Math.max(1, Math.round(snap(extentX * 2)));
  const outHeight = Math.max(1, Math.round(snap(extentY * 2)));
  if (outWidth * outHeight > 4096 * 4096) {
    throw new MotifError(
      "invalid_argument",
      "The rotated and scaled pixels would be too large.",
    );
  }
  const smooth = options.smooth ?? true;
  // Nothing to smooth when nothing turns: sampling the enlarged copy gives the same.
  const turned = sin !== 0 && cos !== 0;
  let source = grid;
  let factor = 1;
  if (smooth && turned) {
    for (let step = 1; step < SMOOTH_FACTOR; step *= 2) {
      source = scale2x(source);
    }
    factor = SMOOTH_FACTOR;
  }
  const out = blankLike(grid.pixels, outWidth * outHeight);
  for (let oy = 0; oy < outHeight; oy++) {
    for (let ox = 0; ox < outWidth; ox++) {
      // From the output pixel's centre back to the source, undoing turn then scale.
      const dx = ox + 0.5 - outWidth / 2;
      const dy = oy + 0.5 - outHeight / 2;
      const sx = snap((dx * cos + dy * sin) / scaleX + width / 2);
      const sy = snap((-dx * sin + dy * cos) / scaleY + height / 2);
      const column = Math.floor(sx * factor);
      const row = Math.floor(sy * factor);
      if (
        column < 0 ||
        row < 0 ||
        column >= source.width ||
        row >= source.height
      ) {
        continue;
      }
      out[oy * outWidth + ox] = source.pixels[row * source.width + column];
    }
  }
  return {
    grid: { width: outWidth, height: outHeight, pixels: out },
    offset: {
      x: Math.round((width - outWidth) / 2),
      y: Math.round((height - outHeight) / 2),
    },
  };
}

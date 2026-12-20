import type { Point } from "@motif/core";

/** How much of a stroke the dither pattern lets through: none means every pixel. */
export type DitherLevel = "none" | "25" | "50" | "75";

/** A 4x4 ordered-dither (Bayer) matrix: thresholds 0 to 15 that spread evenly. */
const BAYER_4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export function bayer(x: number, y: number): number {
  return BAYER_4[(((y % 4) + 4) % 4) * 4 + (((x % 4) + 4) % 4)];
}

/** Whether the primary colour lands on this pixel; the rest of the pattern gets the secondary. */
export function ditherHit(level: DitherLevel, x: number, y: number): boolean {
  if (level === "none") {
    return true;
  }
  return bayer(x, y) < (Number(level) / 100) * 16;
}

/**
 * The palette indices a shading or gradient ramp runs through, from `from` to `to`. Index 0
 * (transparent) is only part of it as an end: a ramp to transparent is just the two ends.
 */
export function rampBetween(from: number, to: number): number[] {
  if (from === 0 || to === 0 || from === to) {
    return from === to ? [from] : [from, to];
  }
  const step = from < to ? 1 : -1;
  const ramp: number[] = [];
  for (let index = from; index !== to + step; index += step) {
    ramp.push(index);
  }
  return ramp;
}

/**
 * Shading: a pixel whose colour is on the ramp moves one step along it, toward the ramp's
 * end, or toward its start when `back`. Other colours are left alone (null).
 */
export function shadeColor(
  current: number,
  ramp: readonly number[],
  back: boolean,
): number | null {
  const position = ramp.indexOf(current);
  if (position < 0) {
    return null;
  }
  const next = ramp[position + (back ? -1 : 1)];
  return next === undefined || next === current ? null : next;
}

/**
 * The ramp colour for a pixel of a gradient from `start` (first ramp colour) to `end` (last),
 * with ordered dithering between neighbouring colours. Past either end it keeps that end's colour.
 */
export function gradientColor(
  x: number,
  y: number,
  start: Point,
  end: Point,
  ramp: readonly number[],
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = dx * dx + dy * dy;
  const t =
    length === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((x - start.x) * dx + (y - start.y) * dy) / length),
        );
  const position = t * (ramp.length - 1);
  const base = Math.floor(position);
  const fraction = position - base;
  const step = fraction * 16 > bayer(x, y) + 0.5 ? 1 : 0;
  return ramp[Math.min(ramp.length - 1, base + step)];
}

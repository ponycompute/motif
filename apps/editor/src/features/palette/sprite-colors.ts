import {
  type ColorMode,
  isDirectColor,
  packHex,
  rgbaToHex,
  toGray,
} from "@motif/core";
import { rampBetween } from "../tools/ink";

/** What the editor needs to read a drawing colour: the mode and the palette. */
export interface ColorSpace {
  colorMode: ColorMode;
  palette: { colors: readonly string[] };
}

/**
 * Drawing colours are stored the way the sprite stores pixels: a palette index in an
 * indexed sprite, an RGBA word in rgb and grayscale ones. These turn them into what the
 * interface shows.
 */
export function colorHex(space: ColorSpace, value: number): string | null {
  if (value === 0) {
    return null;
  }
  if (isDirectColor(space.colorMode)) {
    return rgbaToHex(value);
  }
  return space.palette.colors[value] ?? null;
}

/** The swatch a drawing colour is, or -1 when an rgb colour is not in the palette. */
export function swatchIndexOf(space: ColorSpace, value: number): number {
  if (!isDirectColor(space.colorMode)) {
    return value;
  }
  if (value === 0) {
    return 0;
  }
  return space.palette.colors.findIndex(
    (_, index) => index > 0 && swatchColor(space, index) === value,
  );
}

/** The drawing colour a swatch gives in this sprite. */
export function swatchColor(space: ColorSpace, index: number): number {
  if (!isDirectColor(space.colorMode)) {
    return index;
  }
  const color = space.palette.colors[index];
  if (index === 0 || color === undefined) {
    return 0;
  }
  const word = packHex(color);
  return space.colorMode === "grayscale" ? toGray(word) : word;
}

/** A colour typed or picked as hex, as a drawing colour (grey in a grayscale sprite). */
export function hexToDrawingColor(space: ColorSpace, hex: string): number {
  const word = packHex(hex);
  return space.colorMode === "grayscale" ? toGray(word) : word;
}

/** "3 · #ff0000", "#ff8800" or "transparent", for titles and the status bar. */
export function colorLabel(space: ColorSpace, value: number): string {
  const hex = colorHex(space, value);
  if (hex === null) {
    return "transparent";
  }
  const index = swatchIndexOf(space, value);
  return index > 0 ? `${index} · ${hex}` : hex;
}

/**
 * The colours shading and gradients step through from `from` to `to`: the palette run
 * between them, or just the two ends when either is not a palette colour.
 */
export function colorRamp(
  space: ColorSpace,
  from: number,
  to: number,
): number[] {
  if (!isDirectColor(space.colorMode)) {
    return rampBetween(from, to);
  }
  const start = swatchIndexOf(space, from);
  const end = swatchIndexOf(space, to);
  if (start < 0 || end < 0) {
    return from === to ? [from] : [from, to];
  }
  return rampBetween(start, end).map((index) => swatchColor(space, index));
}

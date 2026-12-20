import { MotifError } from "../errors";
import { parseHexColor } from "../palette/color";

/**
 * How a sprite stores colour. Indexed pixels hold palette indices (0 = transparent). RGB
 * pixels hold their own colour as one 32-bit RGBA word; grayscale is RGB kept grey
 * (r = g = b). In both direct modes the palette is only a set of swatches.
 */
export type ColorMode = "indexed" | "rgb" | "grayscale";

export const COLOR_MODES: readonly ColorMode[] = [
  "indexed",
  "rgb",
  "grayscale",
];

/** One cel's pixels: palette indices (indexed) or RGBA words (rgb, grayscale). */
export type PixelData = Uint8Array | Uint32Array;

export function isDirectColor(mode: ColorMode): boolean {
  return mode !== "indexed";
}

/** A blank cel's pixels in this mode. */
export function blankPixels(mode: ColorMode, count: number): PixelData {
  return mode === "indexed" ? new Uint8Array(count) : new Uint32Array(count);
}

/** Blank pixels of the same kind (indices or RGBA words) as `pixels`. */
export function blankLike(pixels: PixelData, count: number): PixelData {
  return pixels instanceof Uint32Array
    ? new Uint32Array(count)
    : new Uint8Array(count);
}

/**
 * Packs a colour into an RGBA word, red in the low byte, so the array's bytes read R, G,
 * B, A on little-endian machines (the same layout as the palette the Rust core reads).
 * Fully transparent colours are all 0, so 0 always means transparent.
 */
export function packRgba(r: number, g: number, b: number, a = 255): number {
  if (a <= 0) {
    return 0;
  }
  return (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;
}

export function unpackRgba(color: number): {
  r: number;
  g: number;
  b: number;
  a: number;
} {
  return {
    r: color & 0xff,
    g: (color >>> 8) & 0xff,
    b: (color >>> 16) & 0xff,
    a: color >>> 24,
  };
}

export function packHex(color: string): number {
  const { r, g, b, a } = parseHexColor(color);
  return packRgba(r, g, b, a);
}

/** "#rrggbb", or "#rrggbbaa" when not opaque. */
export function rgbaToHex(color: number): string {
  const { r, g, b, a } = unpackRgba(color);
  const hex = (value: number) => value.toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}${a === 255 ? "" : hex(a)}`;
}

/** The colour as grey of the same brightness (Rec. 601 luma), keeping its alpha. */
export function toGray(color: number): number {
  const { r, g, b, a } = unpackRgba(color);
  const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  return packRgba(luma, luma, luma, a);
}

/**
 * Checks a colour for a sprite in this mode and returns it as stored: a palette index for
 * indexed sprites; an RGBA word for rgb (any 32-bit value) and grayscale (made grey).
 */
export function resolveModeColor(
  mode: ColorMode,
  paletteSize: number,
  opType: string,
  color: number,
): number {
  if (mode === "indexed") {
    if (!Number.isInteger(color) || color < 0 || color >= paletteSize) {
      throw new MotifError(
        "invalid_color",
        `${opType}: ${color} is not a palette index. Use 0 (transparent) to ${paletteSize - 1}.`,
      );
    }
    return color;
  }
  if (!Number.isInteger(color) || color < 0 || color > 0xffffffff) {
    throw new MotifError(
      "invalid_color",
      `${opType}: ${color} is not an RGBA colour word.`,
    );
  }
  const packed = color >>> 24 === 0 ? 0 : color;
  return mode === "grayscale" ? toGray(packed) : packed;
}

/** The index of the palette colour closest to an RGBA word (0 for transparent). */
export function nearestPaletteIndex(
  palette: readonly string[],
  color: number,
): number {
  const { r, g, b, a } = unpackRgba(color);
  if (a === 0) {
    return 0;
  }
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 1; index < palette.length; index++) {
    const candidate = parseHexColor(palette[index]);
    const distance =
      (candidate.r - r) ** 2 +
      (candidate.g - g) ** 2 +
      (candidate.b - b) ** 2 +
      (candidate.a - a) ** 2;
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  // Transparent is the best match for a nearly transparent colour.
  return a * a < bestDistance ? 0 : best;
}

/** Converts one cel's pixels from one mode to another. */
export function convertPixels(
  pixels: PixelData,
  from: ColorMode,
  to: ColorMode,
  palette: readonly string[],
): PixelData {
  if (from === to) {
    return pixels.slice();
  }
  if (from === "indexed") {
    const words = palette.map((hex, index) => (index === 0 ? 0 : packHex(hex)));
    const out = new Uint32Array(pixels.length);
    for (let index = 0; index < pixels.length; index++) {
      const word = words[pixels[index]] ?? 0;
      out[index] = to === "grayscale" ? toGray(word) : word;
    }
    return out;
  }
  if (to === "indexed") {
    const cache = new Map<number, number>();
    const out = new Uint8Array(pixels.length);
    for (let index = 0; index < pixels.length; index++) {
      const word = pixels[index];
      let mapped = cache.get(word);
      if (mapped === undefined) {
        mapped = word === 0 ? 0 : nearestPaletteIndex(palette, word);
        cache.set(word, mapped);
      }
      out[index] = mapped;
    }
    return out;
  }
  const out = new Uint32Array(pixels.length);
  for (let index = 0; index < pixels.length; index++) {
    out[index] = to === "grayscale" ? toGray(pixels[index]) : pixels[index];
  }
  return out;
}

/** The distinct colours used in direct-colour cels, for building a palette before indexing. */
export function colorsInUse(cels: Iterable<{ pixels: PixelData }>): number[] {
  const seen = new Set<number>();
  for (const cel of cels) {
    for (const word of cel.pixels) {
      if (word !== 0) {
        seen.add(word);
      }
    }
  }
  return [...seen];
}

/**
 * Straight-alpha RGBA bytes as pixels of this mode: RGBA words (grey in grayscale), or in
 * indexed the nearest palette colour, with mostly see-through pixels left transparent.
 */
export function rgbaToPixels(
  mode: ColorMode,
  palette: readonly string[],
  rgba: Uint8Array | Uint8ClampedArray,
): PixelData {
  const count = Math.floor(rgba.length / 4);
  const pixels = blankPixels(mode, count);
  const cache = new Map<number, number>();
  for (let index = 0; index < count; index++) {
    const at = index * 4;
    const alpha = rgba[at + 3];
    if (alpha === 0) {
      continue;
    }
    if (mode !== "indexed") {
      const word = packRgba(rgba[at], rgba[at + 1], rgba[at + 2], alpha);
      pixels[index] = mode === "grayscale" ? toGray(word) : word;
      continue;
    }
    // A palette colour is opaque or not; a mostly see-through pixel is left out.
    if (alpha < 128) {
      continue;
    }
    const opaque = packRgba(rgba[at], rgba[at + 1], rgba[at + 2]);
    let color = cache.get(opaque);
    if (color === undefined) {
      color = nearestPaletteIndex(palette, opaque);
      cache.set(opaque, color);
    }
    pixels[index] = color;
  }
  return pixels;
}

import { parseHexColor } from "./color";

interface PackedPalette {
  colors: string[];
  packed: Uint32Array;
}

const cache = new WeakMap<readonly string[], PackedPalette>();

/**
 * The palette as little-endian RGBA words (at most 256: a pixel cannot name a higher index),
 * the form the Rust core reads. Throws on a malformed colour, as parsing it always has.
 * Cached per palette array and checked against a copy, since palettes are edited in place.
 */
export function packPalette(colors: readonly string[]): Uint32Array {
  const hit = cache.get(colors);
  if (hit && sameColors(hit.colors, colors)) {
    return hit.packed;
  }
  const packed = new Uint32Array(Math.min(colors.length, 256));
  for (let index = 0; index < colors.length; index++) {
    const { r, g, b, a } = parseHexColor(colors[index]);
    if (index < packed.length) {
      packed[index] = (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;
    }
  }
  cache.set(colors, { colors: [...colors], packed });
  return packed;
}

function sameColors(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

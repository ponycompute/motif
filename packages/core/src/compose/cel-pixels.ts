import { parseHexColor } from "../palette/color";
import { packPalette } from "../palette/packed";
import type { PixelData } from "../sprite/color-mode";
import type { Palette } from "../sprite/sprite";
import { coreWasm, reserveRegions, trimScratch } from "../wasm/runtime";

/**
 * One cel's pixels on their own as RGBA (4 bytes per pixel), ignoring layers: what the
 * timeline's thumbnails draw. An index the palette lacks, or a colour with alpha 0, stays
 * transparent black. Pass `into` to write there instead of into a new array.
 *
 * Runs in the Rust core where WebAssembly is available and gives the same bytes as
 * {@link celToRgbaReference}.
 */
export function celToRgba(
  palette: Palette,
  pixels: PixelData,
  into?: Uint8ClampedArray,
): Uint8ClampedArray {
  if (pixels instanceof Uint32Array) {
    const rgba = wordsToRgba(pixels);
    if (into) {
      into.set(rgba);
      return into;
    }
    return rgba;
  }
  const packed = packPalette(palette.colors);
  const core = coreWasm();
  if (
    !core ||
    pixels.length === 0 ||
    (into && into.length !== pixels.length * 4)
  ) {
    const reference = celToRgbaReference(palette, pixels);
    if (into) {
      // As `into.set(...)` would, mismatched lengths included.
      into.set(reference);
      return into;
    }
    return reference;
  }
  const sizes = [packed.length * 4, pixels.length, pixels.length * 4];
  const [paletteAt, pixelsAt, outputAt] = reserveRegions(core, sizes);
  const buffer = core.memory.buffer;
  new Uint32Array(buffer, paletteAt, packed.length).set(packed);
  new Uint8Array(buffer, pixelsAt, pixels.length).set(pixels);
  core.render_cel_rgba(
    paletteAt,
    packed.length,
    pixelsAt,
    pixels.length,
    outputAt,
  );
  const result = new Uint8ClampedArray(
    core.memory.buffer,
    outputAt,
    pixels.length * 4,
  );
  let output: Uint8ClampedArray;
  if (into) {
    into.set(result);
    output = into;
  } else {
    output = result.slice();
  }
  trimScratch(
    core,
    sizes.reduce((sum, size) => sum + size, 0),
  );
  return output;
}

/** The TypeScript version: the behaviour the Rust core reproduces, bit for bit. */
export function celToRgbaReference(
  palette: Palette,
  pixels: PixelData,
): Uint8ClampedArray {
  if (pixels instanceof Uint32Array) {
    return wordsToRgba(pixels);
  }
  const lookup = palette.colors.map(parseHexColor);
  const output = new Uint8ClampedArray(pixels.length * 4);
  for (let index = 0; index < pixels.length; index++) {
    const color = lookup[pixels[index]];
    if (color && color.a > 0) {
      output.set([color.r, color.g, color.b, color.a], index * 4);
    }
  }
  return output;
}

/** RGBA words (red in the low byte) as RGBA bytes. */
function wordsToRgba(words: Uint32Array): Uint8ClampedArray {
  const output = new Uint8ClampedArray(words.length * 4);
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    const offset = index * 4;
    output[offset] = word & 0xff;
    output[offset + 1] = (word >>> 8) & 0xff;
    output[offset + 2] = (word >>> 16) & 0xff;
    output[offset + 3] = word >>> 24;
  }
  return output;
}

/** Below this many pixels a plain loop beats copying into the module. */
const EMPTY_CHECK_WASM_MIN = 256;

/** True when there is no cel or every pixel is transparent (index 0). */
export function isCelEmpty(pixels: PixelData | undefined): boolean {
  if (!pixels) {
    return true;
  }
  const core = coreWasm();
  if (
    !core ||
    pixels instanceof Uint32Array ||
    pixels.length < EMPTY_CHECK_WASM_MIN
  ) {
    return isCelEmptyReference(pixels);
  }
  // A drawn cel usually has a pixel set early on; look at the start before copying it all.
  for (let index = 0; index < 64; index++) {
    if (pixels[index] !== 0) {
      return false;
    }
  }
  const [at] = reserveRegions(core, [pixels.length]);
  new Uint8Array(core.memory.buffer, at, pixels.length).set(pixels);
  const empty = core.cel_is_empty(at, pixels.length) === 1;
  trimScratch(core, pixels.length);
  return empty;
}

/** The TypeScript version. */
export function isCelEmptyReference(pixels: PixelData | undefined): boolean {
  return !pixels || pixels.every((value) => value === 0);
}

import { MAX_PALETTE_SIZE, parseHexColor } from "@motif/core";
import { type ColorKey, channel, packColor, quantize } from "./quantize";
import type { RgbaPatch } from "./rgba-patch";
import type { ImportWarnings } from "./warnings";

/** Palette slots available besides index 0 (transparent). */
const COLOR_SLOTS = MAX_PALETTE_SIZE - 1;

export interface IndexedColors {
  /** Colours for palette indices 1..n. */
  colors: string[];
  /** Palette indices for each patch, one byte per pixel of the patch. */
  indices: Map<RgbaPatch, Uint8Array>;
}

function toHex(color: ColorKey): string {
  const hex = (value: number) => value.toString(16).padStart(2, "0");
  const alpha = channel(color, 3);
  return `#${hex(channel(color, 0))}${hex(channel(color, 1))}${hex(channel(color, 2))}${alpha === 255 ? "" : hex(alpha)}`;
}

function fromHex(color: string): ColorKey {
  const { r, g, b, a } = parseHexColor(color);
  return packColor(r, g, b, a);
}

/**
 * Turns RGBA patches into palette indices. Fully transparent pixels become index 0. `seed`
 * colours (the source file's own palette, in order) come first so indexed files keep their
 * palette order; colours the seed lacks follow in order of first use. Unused seed colours are
 * dropped, and then colours are merged, only when everything would not fit.
 */
export function indexColors(
  patches: RgbaPatch[],
  seed: string[],
  warnings: ImportWarnings,
): IndexedColors {
  const usage = new Map<ColorKey, number>();
  for (const { rgba } of patches) {
    for (let offset = 0; offset < rgba.length; offset += 4) {
      if (rgba[offset + 3] === 0) {
        continue;
      }
      const key = packColor(
        rgba[offset],
        rgba[offset + 1],
        rgba[offset + 2],
        rgba[offset + 3],
      );
      usage.set(key, (usage.get(key) ?? 0) + 1);
    }
  }

  const seedKeys = seed.map(fromHex);
  const seeded = new Set(seedKeys);
  const unseeded = [...usage.keys()].filter((key) => !seeded.has(key));
  let palette: ColorKey[] | undefined;
  if (seedKeys.length + unseeded.length <= COLOR_SLOTS) {
    palette = [...seedKeys, ...unseeded];
  } else {
    const usedSeed = seedKeys.filter(
      (key, index) => usage.has(key) && seedKeys.indexOf(key) === index,
    );
    if (usedSeed.length + unseeded.length <= COLOR_SLOTS) {
      warnings.add(
        `The palette had ${seedKeys.length - usedSeed.length} colours that no pixel uses; they were left out to make room for the colours the pixels need.`,
      );
      palette = [...usedSeed, ...unseeded];
    }
  }

  const positions = new Map<ColorKey, number>();
  if (palette) {
    palette.forEach((key, index) => {
      if (!positions.has(key)) {
        positions.set(key, index + 1);
      }
    });
  } else {
    const colors = [...usage.keys()];
    const quantized = quantize(
      colors,
      colors.map((key) => usage.get(key) ?? 0),
      COLOR_SLOTS,
    );
    warnings.add(
      `The image uses ${colors.length} different colours, but a Motif palette holds at most ${COLOR_SLOTS}; similar colours were merged to fit.`,
    );
    palette = quantized.palette;
    colors.forEach((key, index) => {
      positions.set(key, quantized.assignment[index] + 1);
    });
  }

  const indices = new Map<RgbaPatch, Uint8Array>();
  for (const patch of patches) {
    const { rgba } = patch;
    const pixels = new Uint8Array(patch.width * patch.height);
    let lastKey = -1;
    let lastIndex = 0;
    for (let pixel = 0; pixel < pixels.length; pixel++) {
      const offset = pixel * 4;
      if (rgba[offset + 3] === 0) {
        continue;
      }
      const key = packColor(
        rgba[offset],
        rgba[offset + 1],
        rgba[offset + 2],
        rgba[offset + 3],
      );
      if (key !== lastKey) {
        lastKey = key;
        lastIndex = positions.get(key) ?? 0;
      }
      pixels[pixel] = lastIndex;
    }
    indices.set(patch, pixels);
  }
  return { colors: palette.map(toHex), indices };
}

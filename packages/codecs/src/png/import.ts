import {
  DEFAULT_FRAME_DURATION_MS,
  MAX_SPRITE_SIZE,
  MotifError,
  parseHexColor,
} from "@motif/core";
import { buildSprite } from "../import/build-sprite";
import { placeRgba } from "../import/rgba-patch";
import type { ImportOptions, ImportResult } from "../import/types";
import { ImportWarnings } from "../import/warnings";
import { type DecodedPng, decodePng } from "./decode";

export interface PngSource {
  image: DecodedPng;
  /** The image's own palette, to keep its order: without see-through entries or padding. */
  paletteSeed: string[];
}

/**
 * Drops what a palette holds only to fill space: entries that are fully transparent (Motif
 * has one transparent slot) and a run of one repeated colour at the end, which is how
 * encoders pad a palette to 16 or 256 entries.
 */
function paletteSeed(palette: string[]): string[] {
  const colors = [...palette];
  let run = 1;
  while (run < colors.length && colors.at(-1 - run) === colors.at(-1)) {
    run++;
  }
  if (run > 1) {
    colors.length -= run;
  }
  return colors.filter((color) => parseHexColor(color).a > 0);
}

/** Decodes a PNG for import and notes what of it Motif cannot keep. */
export function readPngSource(
  bytes: Uint8Array,
  warnings: ImportWarnings,
): PngSource {
  const image = decodePng(bytes);
  if (image.reducedDepth) {
    warnings.add(
      "The image stores 16 bits per channel; Motif colours have 8, so the finer shades were rounded.",
    );
  }
  if (image.animated) {
    warnings.add(
      "This is an animated PNG; only its still image was imported, not its frames.",
    );
  }
  return { image, paletteSeed: paletteSeed(image.palette) };
}

/** Reads a PNG as a sprite of one layer and one frame. */
export function importPng(
  bytes: Uint8Array,
  options: ImportOptions,
): ImportResult {
  const warnings = new ImportWarnings();
  const { image, paletteSeed: seed } = readPngSource(bytes, warnings);
  const { width, height } = image;
  if (width > MAX_SPRITE_SIZE || height > MAX_SPRITE_SIZE) {
    throw new MotifError(
      "invalid_argument",
      `This PNG is ${width}x${height} pixels; Motif sprites can be at most ${MAX_SPRITE_SIZE}x${MAX_SPRITE_SIZE}. If it is a sprite sheet, open it as one by giving the size of a frame.`,
    );
  }
  const patch = placeRgba(image.rgba, 0, 0, width, height, width, height);
  return buildSprite(
    {
      format: "PNG",
      width,
      height,
      layers: [
        {
          name: "Layer 1",
          visible: true,
          opacity: 1,
          cels: [patch && { patch, opacity: 1 }],
        },
      ],
      frameDurationsMs: [DEFAULT_FRAME_DURATION_MS],
      tags: [],
      paletteSeed: seed,
    },
    options,
    warnings,
  );
}

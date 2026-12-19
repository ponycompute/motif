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
import {
  type GridRestoreOptions,
  restorePixelGrid,
} from "../restore/restore-grid";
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

/** Below this confidence a restored grid is reported as a guess worth checking. */
const LOW_RESTORE_CONFIDENCE = 0.4;

/** Notes a faint grid, whose size may be wrong. */
export function addRestoreWarnings(
  confidence: number,
  warnings: ImportWarnings,
): void {
  if (confidence < LOW_RESTORE_CONFIDENCE) {
    warnings.add(
      `The pixel grid was faint (confidence ${confidence.toFixed(2)}), so the size found may be wrong. If the art looks off, give the size of one art pixel or the art's resolution.`,
    );
  }
}

/**
 * Reads a PNG as a sprite of one layer and one frame. With `restore`, the image is taken to be
 * pixel art drawn larger than its pixels (an AI-generated picture, an upscaled screenshot), and
 * is brought back to one pixel per art pixel first.
 */
export function importPng(
  bytes: Uint8Array,
  options: ImportOptions,
  restore?: GridRestoreOptions,
): ImportResult {
  const warnings = new ImportWarnings();
  const source = readPngSource(bytes, warnings);
  let { image, paletteSeed: seed } = source;
  let restored: ImportResult["restored"];
  if (restore) {
    const result = restorePixelGrid(image, restore);
    restored = {
      sourceWidth: image.width,
      sourceHeight: image.height,
      pixelSize: result.pixelSize,
      confidence: result.confidence,
      ...(result.background === undefined
        ? {}
        : { background: result.background }),
    };
    addRestoreWarnings(result.confidence, warnings);
    image = { ...image, ...result.image };
    // The file's own palette held the noisy colours; the restored ones replace it.
    seed = [];
  }
  const { width, height } = image;
  if (width > MAX_SPRITE_SIZE || height > MAX_SPRITE_SIZE) {
    throw new MotifError(
      "invalid_argument",
      restore
        ? `The restored art is ${width}x${height} pixels; Motif sprites can be at most ${MAX_SPRITE_SIZE}x${MAX_SPRITE_SIZE}. Give a larger pixel size or a smaller resolution.`
        : `This PNG is ${width}x${height} pixels; Motif sprites can be at most ${MAX_SPRITE_SIZE}x${MAX_SPRITE_SIZE}. If it is a sprite sheet, open it as one by giving the size of a frame. If it is pixel art drawn larger (such as an AI-generated image), restore its pixel grid.`,
    );
  }
  const patch = placeRgba(image.rgba, 0, 0, width, height, width, height);
  const result = buildSprite(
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
  return restored ? { ...result, restored } : result;
}

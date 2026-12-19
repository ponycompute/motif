import { MAX_SPRITE_SIZE, MotifError } from "@motif/core";
import type { DecodedAnimation } from "../png/decode";
import { addRestoreWarnings } from "../png/import";
import {
  type GridRestoreOptions,
  restorePixelGrids,
} from "../restore/restore-grid";
import { buildSprite } from "./build-sprite";
import { placeRgba } from "./rgba-patch";
import type { ImportOptions, ImportResult, RestoreReport } from "./types";
import { ImportWarnings } from "./warnings";

/**
 * Reads a decoded animation (a GIF or an animated PNG) as a sprite of one layer with one cel
 * per frame, keeping each frame's duration. With `restore`, every frame is brought back to one
 * pixel per art pixel on one shared grid and palette, so the frames line up.
 */
export function importAnimation(
  animation: DecodedAnimation,
  format: string,
  options: ImportOptions,
  restore?: GridRestoreOptions,
): ImportResult {
  const warnings = new ImportWarnings();
  if (animation.reducedDepth) {
    warnings.add(
      "The image stores 16 bits per channel; Motif colours have 8, so the finer shades were rounded.",
    );
  }
  let { width, height } = animation;
  let images = animation.frames.map((frame) => frame.rgba);
  let restored: RestoreReport | undefined;
  if (restore) {
    const result = restorePixelGrids(
      images.map((rgba) => ({ width, height, rgba })),
      restore,
    );
    restored = {
      sourceWidth: width,
      sourceHeight: height,
      pixelSize: result.pixelSize,
      confidence: result.confidence,
      ...(result.background === undefined
        ? {}
        : { background: result.background }),
    };
    addRestoreWarnings(result.confidence, warnings);
    width = result.images[0].width;
    height = result.images[0].height;
    images = result.images.map((image) => image.rgba);
  }
  if (width > MAX_SPRITE_SIZE || height > MAX_SPRITE_SIZE) {
    throw new MotifError(
      "invalid_argument",
      restore
        ? `The restored art is ${width}x${height} pixels; Motif sprites can be at most ${MAX_SPRITE_SIZE}x${MAX_SPRITE_SIZE}. Give a larger pixel size or a smaller resolution.`
        : `This ${format} is ${width}x${height} pixels; Motif sprites can be at most ${MAX_SPRITE_SIZE}x${MAX_SPRITE_SIZE}. If it is pixel art drawn larger (such as an AI-generated animation), restore its pixel grid.`,
    );
  }
  const result = buildSprite(
    {
      format,
      width,
      height,
      layers: [
        {
          name: "Layer 1",
          visible: true,
          opacity: 1,
          cels: images.map((rgba) => {
            const patch = placeRgba(rgba, 0, 0, width, height, width, height);
            return patch && { patch, opacity: 1 };
          }),
        },
      ],
      frameDurationsMs: animation.frames.map((frame) => frame.durationMs),
      tags: [],
      paletteSeed: [],
    },
    options,
    warnings,
  );
  return restored ? { ...result, restored } : result;
}

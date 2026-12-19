import { MotifError } from "@motif/core";
import type { ImportOptions, ImportResult } from "../import/types";
import { ImportWarnings } from "../import/warnings";
import { encodePng } from "../png/encode";
import { addRestoreWarnings, readPngSource } from "../png/import";
import { importSpriteSheet } from "../spritesheet/import-sheet";
import { type GridRestoreOptions, restorePixelGrid } from "./restore-grid";

export interface RestoredSheetSlicing {
  /** One frame's size in the image as it is, in screen pixels. */
  frameWidth: number;
  frameHeight: number;
  /** How many cells to take, left to right then top to bottom. Defaults to all but empty ones at the end. */
  frameCount?: number;
}

/**
 * Opens a sprite sheet of pixel art drawn larger than its pixels, such as an AI-generated
 * animation strip, as frames at one pixel per art pixel.
 *
 * Every frame gets the same grid and the same palette, so the animation does not jitter or
 * flicker between frames: the grid is found once over the whole sheet, each frame is given a
 * whole number of art pixels, and the sheet is restored in one go to exactly that many before
 * it is cut. In `restore`, `targetWidth` and `targetHeight` are one frame's size in art pixels.
 * Empty edges are not trimmed, since frames must keep their places.
 */
export function importRestoredSheet(
  bytes: Uint8Array,
  slicing: RestoredSheetSlicing,
  restore: GridRestoreOptions,
  options: ImportOptions,
): ImportResult {
  const warnings = new ImportWarnings();
  const { image } = readPngSource(bytes, warnings);
  const { frameWidth, frameHeight, frameCount } = slicing;
  const columns = Math.floor(image.width / frameWidth);
  const rows = Math.floor(image.height / frameHeight);
  if (columns < 1 || rows < 1) {
    throw new MotifError(
      "invalid_argument",
      `Frames of ${frameWidth}x${frameHeight} do not fit in this ${image.width}x${image.height} image.`,
    );
  }
  if (image.width % frameWidth !== 0 || image.height % frameHeight !== 0) {
    warnings.add(
      "The image is not a whole number of frames, so its right or bottom edge was left out.",
    );
  }

  // Only whole frames, so the grid is found and placed on what will be kept.
  const width = columns * frameWidth;
  const height = rows * frameHeight;
  const rgba = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const start = row * image.width * 4;
    rgba.set(image.rgba.subarray(start, start + width * 4), row * width * 4);
  }
  const sheet = { width, height, rgba };

  let artWidth = restore.targetWidth;
  let artHeight = restore.targetHeight;
  if (artWidth === undefined || artHeight === undefined) {
    const pixelSize =
      restore.pixelSize ??
      restorePixelGrid(sheet, {
        ...restore,
        transparentBackground: false,
        trim: false,
      }).pixelSize;
    artWidth = Math.max(1, Math.round(frameWidth / pixelSize));
    artHeight = Math.max(1, Math.round(frameHeight / pixelSize));
  }
  const result = restorePixelGrid(sheet, {
    ...restore,
    targetWidth: columns * artWidth,
    targetHeight: rows * artHeight,
    trim: false,
  });
  addRestoreWarnings(result.confidence, warnings);

  const restoredSheet = encodePng(
    result.image.rgba,
    result.image.width,
    result.image.height,
  );
  const cut = importSpriteSheet(
    restoredSheet,
    { frameWidth: artWidth, frameHeight: artHeight, frameCount },
    options,
  );
  return {
    sprite: cut.sprite,
    warnings: [...warnings.list(), ...cut.warnings],
    restored: {
      sourceWidth: image.width,
      sourceHeight: image.height,
      pixelSize: result.pixelSize,
      confidence: result.confidence,
      ...(result.background === undefined
        ? {}
        : { background: result.background }),
    },
  };
}

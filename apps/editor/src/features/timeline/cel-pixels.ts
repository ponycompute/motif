import { isCelEmpty, type PixelData } from "@motif/core";
import { pixelVersion } from "../session/pixel-version";

/** The longest side of a thumbnail's bitmap: a timeline cell on a 2x display. */
const MAX_THUMBNAIL_SIDE = 72;

/** The bitmap size for a cel's thumbnail: the cel's own size, or smaller in the same shape. */
export function thumbnailSize(
  width: number,
  height: number,
): { width: number; height: number } {
  const scale = Math.min(1, MAX_THUMBNAIL_SIDE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Pixels scaled to another size by taking the nearest one, as CSS `pixelated` does. */
export function resamplePixels(
  pixels: PixelData,
  from: { width: number; height: number },
  to: { width: number; height: number },
): PixelData {
  if (from.width === to.width && from.height === to.height) {
    return pixels;
  }
  const length = to.width * to.height;
  const result =
    pixels instanceof Uint32Array
      ? new Uint32Array(length)
      : new Uint8Array(length);
  for (let y = 0; y < to.height; y++) {
    const row = Math.floor(((y + 0.5) * from.height) / to.height) * from.width;
    for (let x = 0; x < to.width; x++) {
      const column = Math.floor(((x + 0.5) * from.width) / to.width);
      result[y * to.width + x] = pixels[row + column];
    }
  }
  return result;
}

const checked = new WeakMap<PixelData, { version: number; empty: boolean }>();

/** Whether a cel has nothing drawn on it, looked up again only once its pixels change. */
export function isEmptyCel(pixels: PixelData | undefined): boolean {
  if (!pixels) {
    return true;
  }
  const version = pixelVersion(pixels);
  const known = checked.get(pixels);
  if (known?.version === version) {
    return known.empty;
  }
  const empty = isCelEmpty(pixels);
  checked.set(pixels, { version, empty });
  return empty;
}

import type { Rect } from "../geometry/rect";
import type { PixelData } from "../sprite/color-mode";
import { markPixelsChanged } from "../sprite/pixel-version";
import type { Cel, CelKey } from "../sprite/sprite";
import type { PixelPatch } from "./op";

export interface PixelWriter {
  /** Writes one pixel. Out-of-canvas coordinates are ignored. */
  set(x: number, y: number, color: number): void;
  /** The patch for everything written so far, or null when nothing changed. */
  finish(): PixelPatch | null;
}

export function copyRegion(
  pixels: PixelData,
  width: number,
  rect: Rect,
): PixelData {
  const region =
    pixels instanceof Uint32Array
      ? new Uint32Array(rect.width * rect.height)
      : new Uint8Array(rect.width * rect.height);
  for (let row = 0; row < rect.height; row++) {
    const start = (rect.y + row) * width + rect.x;
    region.set(pixels.subarray(start, start + rect.width), row * rect.width);
  }
  return region;
}

/** Writes into a cel in place while tracking what a later undo needs. */
export function createPixelWriter(
  key: CelKey,
  cel: Cel,
  width: number,
  height: number,
  /** When given, writes outside it are ignored, like writes outside the canvas. */
  clip?: Rect,
): PixelWriter {
  const pixels = cel.pixels;
  let original: PixelData | null = null;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  return {
    set(x, y, color) {
      if (x < 0 || y < 0 || x >= width || y >= height) {
        return;
      }
      if (
        clip &&
        (x < clip.x ||
          y < clip.y ||
          x >= clip.x + clip.width ||
          y >= clip.y + clip.height)
      ) {
        return;
      }
      const index = y * width + x;
      if (pixels[index] === color) {
        return;
      }
      if (original === null) {
        original = pixels.slice();
        markPixelsChanged(pixels);
      }
      pixels[index] = color;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    },
    finish() {
      if (original === null) {
        return null;
      }
      const rect: Rect = {
        x: minX,
        y: minY,
        width: maxX - minX + 1,
        height: maxY - minY + 1,
      };
      return {
        kind: "pixels",
        celKey: key,
        rect,
        canvas: { width, height },
        before: copyRegion(original, width, rect),
        after: copyRegion(pixels, width, rect),
      };
    },
  };
}

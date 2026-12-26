import type { PixelData } from "@motif/core";

const versions = new WeakMap<PixelData, number>();

/**
 * How many times these pixels have changed in place. Together with the array itself this
 * says whether a cel looks as it did, so views of the cels that stayed the same can be kept.
 */
export function pixelVersion(pixels: PixelData): number {
  return versions.get(pixels) ?? 0;
}

/** To be called whenever pixels are written in place. */
export function markPixelsChanged(pixels: PixelData): void {
  versions.set(pixels, pixelVersion(pixels) + 1);
}

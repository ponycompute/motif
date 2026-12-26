import type { PixelData } from "./color-mode";

const versions = new WeakMap<PixelData, number>();

/**
 * How many times these pixels have changed in place. Together with the array itself this
 * says whether a cel looks as it did, so what was worked out from a cel (its thumbnail, its saved text) can be kept until then.
 */
export function pixelVersion(pixels: PixelData): number {
  return versions.get(pixels) ?? 0;
}

/** Everything that writes a cel's pixels in place must call this. */
export function markPixelsChanged(pixels: PixelData): void {
  versions.set(pixels, pixelVersion(pixels) + 1);
}

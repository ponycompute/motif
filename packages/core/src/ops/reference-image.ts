import { nearestPaletteIndex, packRgba, toGray } from "../sprite/color-mode";
import type { Sprite } from "../sprite/sprite";
import type { Op } from "./op";

export interface ReferenceImage {
  width: number;
  height: number;
  /** Straight-alpha RGBA, 4 bytes per pixel. */
  rgba: Uint8Array | Uint8ClampedArray;
}

/**
 * Scales an image to fit the canvas, keeping its shape, and centres it: shrinking averages
 * each block of pixels (weighted by alpha), growing repeats pixels.
 */
export function fitImage(
  image: ReferenceImage,
  width: number,
  height: number,
): {
  rgba: Uint8ClampedArray;
  rect: { x: number; y: number; w: number; h: number };
} {
  const scale = Math.min(width / image.width, height / image.height);
  const w = Math.max(1, Math.min(width, Math.round(image.width * scale)));
  const h = Math.max(1, Math.min(height, Math.round(image.height * scale)));
  const x = Math.floor((width - w) / 2);
  const y = Math.floor((height - h) / 2);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < h; row++) {
    const top = Math.floor((row * image.height) / h);
    const bottom = Math.max(
      top + 1,
      Math.floor(((row + 1) * image.height) / h),
    );
    for (let column = 0; column < w; column++) {
      const left = Math.floor((column * image.width) / w);
      const right = Math.max(
        left + 1,
        Math.floor(((column + 1) * image.width) / w),
      );
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      for (let sy = top; sy < bottom; sy++) {
        for (let sx = left; sx < right; sx++) {
          const at = (sy * image.width + sx) * 4;
          const alpha = image.rgba[at + 3];
          r += image.rgba[at] * alpha;
          g += image.rgba[at + 1] * alpha;
          b += image.rgba[at + 2] * alpha;
          a += alpha;
          count++;
        }
      }
      const out = ((y + row) * width + x + column) * 4;
      if (a > 0) {
        rgba[out] = Math.round(r / a);
        rgba[out + 1] = Math.round(g / a);
        rgba[out + 2] = Math.round(b / a);
        rgba[out + 3] = Math.round(a / count);
      }
    }
  }
  return { rgba, rect: { x, y, w, h } };
}

/**
 * The ops that add `image` as a reference layer on top, fitted to the canvas on every frame
 * (as one linked cel). In an indexed sprite each pixel becomes the nearest palette colour,
 * so an rgb sprite keeps a photo's colours far better.
 */
export function referenceLayerOps(
  sprite: Sprite,
  image: ReferenceImage,
  name = "Reference",
): Extract<Op, { type: "add_layer" | "set_pixels" | "link_cels" }>[] {
  const { rgba } = fitImage(image, sprite.width, sprite.height);
  const cache = new Map<number, number>();
  const pixels: { x: number; y: number; color: number }[] = [];
  for (let index = 0; index < sprite.width * sprite.height; index++) {
    const at = index * 4;
    const alpha = rgba[at + 3];
    if (alpha === 0) {
      continue;
    }
    const word = packRgba(rgba[at], rgba[at + 1], rgba[at + 2], alpha);
    let color: number;
    if (sprite.colorMode === "indexed") {
      // A palette colour is opaque or not; a mostly see-through pixel is left out.
      if (alpha < 128) {
        continue;
      }
      const opaque = packRgba(rgba[at], rgba[at + 1], rgba[at + 2]);
      color =
        cache.get(opaque) ?? nearestPaletteIndex(sprite.palette.colors, opaque);
      cache.set(opaque, color);
      if (color === 0) {
        continue;
      }
    } else {
      color = sprite.colorMode === "grayscale" ? toGray(word) : word;
    }
    pixels.push({
      x: index % sprite.width,
      y: Math.floor(index / sprite.width),
      color,
    });
  }
  const layer = `L${sprite.nextLayerNumber}`;
  const first = sprite.frames[0].id;
  const ops: ReturnType<typeof referenceLayerOps> = [
    { type: "add_layer", name, reference: true },
  ];
  if (pixels.length > 0) {
    ops.push({
      type: "set_pixels",
      target: { layer, frame: first },
      pixels,
    });
  }
  if (sprite.frames.length > 1) {
    ops.push({
      type: "link_cels",
      layer,
      frames: sprite.frames.map((frame) => frame.id),
    });
  }
  return ops;
}

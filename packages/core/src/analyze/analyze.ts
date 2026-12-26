import { MotifError } from "../errors";
import type { Point, Rect } from "../geometry/rect";
import { type PixelData, rgbaToHex } from "../sprite/color-mode";
import { ancestorsOf, isLayerShown } from "../sprite/layer-tree";
import {
  blankCelPixels,
  celKey,
  type Sprite,
  TRANSPARENT,
} from "../sprite/sprite";

/**
 * The palette index that shows at each pixel of a frame: the topmost visible layer's
 * non-transparent index. Layer opacity is ignored, so this is what an artist would call
 * the pixel's colour rather than its blended RGB.
 */
export function compositeIndices(sprite: Sprite, frameId: string): PixelData {
  if (!sprite.frames.some((frame) => frame.id === frameId)) {
    throw new MotifError("frame_not_found", `No frame "${frameId}".`);
  }
  // In rgb and grayscale sprites, the RGBA word on top instead of an index.
  const output = blankCelPixels(sprite);
  sprite.layers.forEach((layer, layerIndex) => {
    const cel = sprite.cels.get(celKey({ layer: layer.id, frame: frameId }));
    if (
      !cel ||
      !isLayerShown(sprite.layers, layerIndex) ||
      sprite.layers[layerIndex].reference ||
      layer.opacity <= 0 ||
      ancestorsOf(sprite.layers, layerIndex).some((group) => group.opacity <= 0)
    ) {
      return;
    }
    for (let index = 0; index < output.length; index++) {
      if (cel.pixels[index] !== TRANSPARENT) {
        output[index] = cel.pixels[index];
      }
    }
  });
  return output;
}

export interface FrameAnalysis {
  frame: string;
  /** Bounding box of the non-transparent pixels; null for an empty frame. */
  bounds: Rect | null;
  opaquePixels: number;
  /**
   * Pixels per colour, most used first; transparent is left out. `index` is the palette
   * index, or in rgb and grayscale sprites the RGBA word, given as hex in `color`.
   */
  colors: { index: number; count: number; color?: string }[];
  /** Opaque pixels with no opaque neighbour, even diagonally: usually stray specks. */
  isolatedPixels: Point[];
  /** Opaque pixels whose colour none of their 8 neighbours share. Often noise, sometimes a highlight. */
  lonePixels: Point[];
}

export interface FrameDiff {
  from: string;
  to: string;
  changedPixels: number;
  /** Bounding box of the changed pixels; null when the frames look the same. */
  bounds: Rect | null;
}

function boundsOf(
  width: number,
  height: number,
  include: (index: number) => boolean,
): { bounds: Rect | null; count: number } {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (include(y * width + x)) {
        count++;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  return {
    bounds:
      count === 0
        ? null
        : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 },
    count,
  };
}

export function analyzeFrame(sprite: Sprite, frameId: string): FrameAnalysis {
  const { width, height } = sprite;
  const pixels = compositeIndices(sprite, frameId);
  const { bounds, count } = boundsOf(
    width,
    height,
    (index) => pixels[index] !== TRANSPARENT,
  );
  const counts = new Map<number, number>();
  const isolatedPixels: Point[] = [];
  const lonePixels: Point[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = pixels[y * width + x];
      if (color === TRANSPARENT) {
        continue;
      }
      counts.set(color, (counts.get(color) ?? 0) + 1);
      let opaqueNeighbours = 0;
      let sameNeighbours = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (
            (dx === 0 && dy === 0) ||
            nx < 0 ||
            ny < 0 ||
            nx >= width ||
            ny >= height
          ) {
            continue;
          }
          const neighbour = pixels[ny * width + nx];
          if (neighbour !== TRANSPARENT) {
            opaqueNeighbours++;
          }
          if (neighbour === color) {
            sameNeighbours++;
          }
        }
      }
      if (opaqueNeighbours === 0) {
        isolatedPixels.push({ x, y });
      } else if (sameNeighbours === 0) {
        lonePixels.push({ x, y });
      }
    }
  }
  return {
    frame: frameId,
    bounds,
    opaquePixels: count,
    colors: [...counts]
      .map(([index, pixelCount]) =>
        sprite.colorMode === "indexed"
          ? { index, count: pixelCount }
          : { index, count: pixelCount, color: rgbaToHex(index) },
      )
      .sort((a, b) => b.count - a.count || a.index - b.index),
    isolatedPixels,
    lonePixels,
  };
}

/** Which pixels look different between two frames, comparing the colours that show. */
export function diffFrames(
  sprite: Sprite,
  from: string,
  to: string,
): FrameDiff {
  const a = compositeIndices(sprite, from);
  const b = compositeIndices(sprite, to);
  const { bounds, count } = boundsOf(
    sprite.width,
    sprite.height,
    (index) => a[index] !== b[index],
  );
  return { from, to, changedPixels: count, bounds };
}

/** One byte per pixel, 1 where the two frames show different colours. */
export function diffMask(sprite: Sprite, from: string, to: string): Uint8Array {
  const a = compositeIndices(sprite, from);
  const b = compositeIndices(sprite, to);
  return Uint8Array.from(a, (value, index) => (value === b[index] ? 0 : 1));
}

/** Palette indices (other than 0) that no cel or tile uses. */
export function unusedPaletteIndices(sprite: Sprite): number[] {
  if (sprite.colorMode !== "indexed") {
    // Pixels hold their own colours; swatches are never "used" by them.
    return [];
  }
  const used = new Set<number>();
  for (const cel of sprite.cels.values()) {
    for (const value of cel.pixels) {
      used.add(value);
    }
  }
  for (const { tiles } of sprite.tilesets) {
    for (const tile of tiles) {
      for (const value of tile) {
        used.add(value);
      }
    }
  }
  const unused: number[] = [];
  for (let index = 1; index < sprite.palette.colors.length; index++) {
    if (!used.has(index)) {
      unused.push(index);
    }
  }
  return unused;
}

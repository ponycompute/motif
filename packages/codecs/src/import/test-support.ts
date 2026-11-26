import { expect } from "bun:test";
import { flattenFrame, type Sprite } from "@motif/core";

export type Color = [r: number, g: number, b: number, a: number];

/** A canvas-sized RGBA image to describe what one layer of a source file shows. */
export class Canvas {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.rgba = new Uint8Array(width * height * 4);
  }

  set(x: number, y: number, color: Color): this {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height) {
      this.rgba.set(color, (y * this.width + x) * 4);
    }
    return this;
  }

  /** Draws `colors` (row-major, `width` wide) with its top-left corner at (x, y), clipped. */
  draw(x: number, y: number, width: number, colors: Color[]): this {
    colors.forEach((color, index) => {
      this.set(x + (index % width), y + Math.floor(index / width), color);
    });
    return this;
  }
}

export interface ExpectedLayer {
  canvas: Canvas;
  opacity?: number;
  visible?: boolean;
}

/** Straight-alpha "over" compositing of the layers, bottom first, as Motif's renderer does it. */
export function composite(
  width: number,
  height: number,
  layers: ExpectedLayer[],
): Uint8ClampedArray {
  const output = new Uint8ClampedArray(width * height * 4);
  for (const { canvas, opacity = 1, visible = true } of layers) {
    if (!visible) {
      continue;
    }
    for (let offset = 0; offset < output.length; offset += 4) {
      const sourceAlpha = (canvas.rgba[offset + 3] / 255) * opacity;
      if (sourceAlpha <= 0) {
        continue;
      }
      const destinationAlpha = output[offset + 3] / 255;
      const alpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha);
      for (let channel = 0; channel < 3; channel++) {
        output[offset + channel] =
          (canvas.rgba[offset + channel] * sourceAlpha +
            output[offset + channel] * destinationAlpha * (1 - sourceAlpha)) /
          alpha;
      }
      output[offset + 3] = alpha * 255;
    }
  }
  return output;
}

/** Compares a rendered frame with the expected picture and names the first pixel that differs. */
export function expectFrame(
  sprite: Sprite,
  frameId: string,
  expected: Uint8ClampedArray,
): void {
  const actual = flattenFrame(sprite, frameId);
  for (let offset = 0; offset < expected.length; offset += 4) {
    const index = offset / 4;
    const where = `${frameId} pixel (${index % sprite.width}, ${Math.floor(index / sprite.width)})`;
    expect([where, ...actual.subarray(offset, offset + 4)]).toEqual([
      where,
      ...expected.subarray(offset, offset + 4),
    ]);
  }
  expect(actual.length).toBe(expected.length);
}

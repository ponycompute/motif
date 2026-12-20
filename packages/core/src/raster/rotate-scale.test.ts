import { expect, test } from "bun:test";
import { applyOps } from "../history/transaction";
import type { PixelGrid } from "../ops/op";
import { rgbaToPixels } from "../sprite/color-mode";
import { getCel } from "../sprite/sprite";
import { testSprite } from "../test-support";
import { rotateScaleGrid, scale2x } from "./rotate-scale";

const grid = (width: number, values: number[]): PixelGrid => ({
  width,
  height: values.length / width,
  pixels: Uint8Array.from(values),
});

test("quarter turns are exact and keep the centre", () => {
  const { grid: turned, offset } = rotateScaleGrid(
    grid(3, [1, 2, 3, 4, 5, 6]),
    {
      angle: 90,
    },
  );
  // Clockwise: the left column becomes the top row, read bottom to top.
  expect(turned).toMatchObject({ width: 2, height: 3 });
  expect(Array.from(turned.pixels)).toEqual([4, 1, 5, 2, 6, 3]);
  expect(offset).toEqual({ x: 1, y: -0 });
  const half = rotateScaleGrid(grid(2, [1, 2, 3, 4]), { angle: 180 });
  expect(Array.from(half.grid.pixels)).toEqual([4, 3, 2, 1]);
});

test("scaling repeats pixels and can shrink", () => {
  const { grid: big, offset } = rotateScaleGrid(grid(2, [1, 2, 3, 4]), {
    angle: 0,
    scaleX: 2,
    scaleY: 2,
  });
  expect(big.width).toBe(4);
  expect(Array.from(big.pixels)).toEqual([
    1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 4, 4, 3, 3, 4, 4,
  ]);
  expect(offset).toEqual({ x: -1, y: -1 });
  const small = rotateScaleGrid(grid(4, new Array(16).fill(7)), {
    angle: 0,
    scaleX: 0.5,
    scaleY: 0.5,
  });
  expect(small.grid).toMatchObject({ width: 2, height: 2 });
  expect(() => rotateScaleGrid(grid(1, [1]), { angle: 0, scaleX: 0 })).toThrow(
    /scaleX must be above 0/,
  );
});

test("a 45° turn grows the box and keeps only the sprite's colours", () => {
  const square = grid(4, new Array(16).fill(5));
  for (const smooth of [true, false]) {
    const { grid: turned } = rotateScaleGrid(square, { angle: 45, smooth });
    expect(turned.width).toBe(6);
    expect(new Set(turned.pixels)).toEqual(new Set([0, 5]));
    // The corners are empty and the middle is filled.
    expect(turned.pixels[0]).toBe(0);
    expect(turned.pixels[3 * 6 + 3]).toBe(5);
  }
});

test("scale2x rounds a diagonal step", () => {
  const out = scale2x(grid(2, [1, 0, 1, 1]));
  expect(out).toMatchObject({ width: 4, height: 4 });
  // The empty corner's inner quarter takes the diagonal's colour.
  expect(Array.from(out.pixels)).toEqual([
    1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1,
  ]);
});

test("the rotate op turns a region in place", () => {
  const sprite = testSprite(4, 4);
  applyOps(sprite, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [
        { x: 0, y: 1, color: 1 },
        { x: 1, y: 1, color: 2 },
        { x: 2, y: 1, color: 3 },
      ],
    },
    {
      type: "rotate",
      target: { layer: "L1", frame: "F1" },
      rect: { x: 0, y: 0, width: 3, height: 3 },
      angle: 90,
    },
  ]);
  const pixels = getCel(sprite, { layer: "L1", frame: "F1" }).pixels;
  expect([pixels[1], pixels[5], pixels[9]]).toEqual([1, 2, 3]);
  expect(pixels[4]).toBe(0);
});

test("rgba becomes palette indices or rgba words", () => {
  const rgba = Uint8Array.from([255, 0, 0, 255, 0, 0, 0, 0, 10, 20, 30, 60]);
  expect(
    Array.from(rgbaToPixels("indexed", ["#00000000", "#ff0000"], rgba)),
  ).toEqual([1, 0, 0]);
  const words = rgbaToPixels("rgb", [], rgba);
  expect(words[0]).toBe(0xff0000ff);
  expect(words[2]).toBeGreaterThan(0);
});

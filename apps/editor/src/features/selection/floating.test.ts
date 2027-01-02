import { describe, expect, test } from "bun:test";
import {
  clearWrites,
  type Floating,
  floatingSelection,
  floatingWrites,
  liftFloating,
  liftGrid,
  transformFloating,
  transformGrid,
} from "./floating";

/** A 4x3 cel: a 2x2 block of colour 1 at (0,0) and one pixel of colour 2 at (3,2). */
function cel(): Uint8Array {
  // biome-ignore format: rows of the cel
  return Uint8Array.from([
    1, 1, 0, 0,
    1, 1, 0, 0,
    0, 0, 0, 2,
  ]);
}

const target = { layer: "L1", frame: "F1" };

describe("transformGrid", () => {
  const grid = {
    width: 3,
    height: 2,
    pixels: Uint8Array.from([1, 2, 3, 4, 5, 6]),
  };

  test("flips", () => {
    expect([...transformGrid(grid, "flip_horizontal").pixels]).toEqual([
      3, 2, 1, 6, 5, 4,
    ]);
    expect([...transformGrid(grid, "flip_vertical").pixels]).toEqual([
      4, 5, 6, 1, 2, 3,
    ]);
  });

  test("rotates a quarter turn either way, swapping the sides", () => {
    const cw = transformGrid(grid, "rotate_cw");
    expect([cw.width, cw.height]).toEqual([2, 3]);
    expect([...cw.pixels]).toEqual([4, 1, 5, 2, 6, 3]);
    const ccw = transformGrid(grid, "rotate_ccw");
    expect([...ccw.pixels]).toEqual([3, 6, 2, 5, 1, 4]);
    expect([...transformGrid(cw, "rotate_ccw").pixels]).toEqual([
      ...grid.pixels,
    ]);
  });

  test("a rotation keeps the floating pixels' centre", () => {
    const floating: Floating = {
      target,
      grid: { width: 4, height: 2, pixels: new Uint8Array(8) },
      x: 10,
      y: 10,
      source: null,
      label: "Paste",
    };
    const turned = transformFloating(floating, "rotate_cw");
    expect([turned.x, turned.y, turned.grid.width, turned.grid.height]).toEqual(
      [11, 9, 2, 4],
    );
  });
});

describe("floatingWrites", () => {
  test("a move clears the source and lands on top, without erasing under transparent pixels", () => {
    const pixels = cel();
    const writes = floatingWrites(
      {
        target,
        grid: liftGrid(pixels, 4, { x: 0, y: 0, width: 3, height: 3 }),
        x: 1,
        y: 0,
        source: { x: 0, y: 0, width: 3, height: 3 },
        label: "Move selection",
      },
      pixels,
      4,
      3,
    );
    const after = pixels.slice();
    for (const write of writes) {
      after[write.y * 4 + write.x] = write.color;
    }
    // biome-ignore format: rows of the cel
    expect([...after]).toEqual([
      0, 1, 1, 0,
      0, 1, 1, 0,
      0, 0, 0, 2,
    ]);
  });

  test("a paste off the edge is clipped and leaves the rest alone", () => {
    const pixels = cel();
    const writes = floatingWrites(
      {
        target,
        grid: { width: 2, height: 2, pixels: Uint8Array.from([3, 3, 3, 3]) },
        x: 3,
        y: -1,
        source: null,
        label: "Paste",
      },
      pixels,
      4,
      3,
    );
    expect(writes).toEqual([{ x: 3, y: 0, color: 3 }]);
  });
});

describe("clearWrites", () => {
  test("erases only the pixels that are not already transparent", () => {
    expect(clearWrites(cel(), 4, { x: 1, y: 1, width: 3, height: 2 })).toEqual([
      { x: 1, y: 1, color: 0 },
      { x: 3, y: 2, color: 0 },
    ]);
  });
});

describe("masked selections", () => {
  // A 4x3 cel, every pixel colour 5; the selection is an L in the top-left 2x2.
  const filled = new Uint8Array(12).fill(5);
  const selection = {
    rect: { x: 0, y: 0, width: 2, height: 2 },
    mask: Uint8Array.from([1, 0, 1, 1]),
  };
  const target = { layer: "l", frame: "f" };

  test("lifting leaves the unselected pixels behind", () => {
    const floating = liftFloating(
      [{ target, pixels: filled }],
      4,
      selection,
      false,
    );
    expect([...floating.grid.pixels]).toEqual([5, 0, 5, 5]);
    // Placed one to the right: only the three selected pixels are cleared at the source.
    const writes = floatingWrites({ ...floating, x: 2 }, filled, 4, 3);
    expect(writes).toEqual([
      { x: 0, y: 0, color: 0 },
      { x: 0, y: 1, color: 0 },
      { x: 1, y: 1, color: 0 },
    ]);
  });

  test("the mask turns with the pixels and is cropped to the canvas", () => {
    const floating = liftFloating(
      [{ target, pixels: filled }],
      4,
      selection,
      false,
    );
    const turned = transformFloating(floating, "flip_horizontal");
    expect([...(turned.mask ?? [])]).toEqual([0, 1, 1, 1]);
    const off = floatingSelection({ ...turned, x: -1 }, 4, 3);
    expect(off).toEqual({
      rect: { x: 0, y: 0, width: 1, height: 2 },
      mask: Uint8Array.from([1, 1]),
    });
  });

  test("clearing with a mask erases only the selected pixels", () => {
    expect(clearWrites(filled, 4, selection.rect, selection.mask)).toHaveLength(
      3,
    );
  });
});

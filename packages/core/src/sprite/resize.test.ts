import { describe, expect, test } from "bun:test";
import { anchorOffset, resizePixels } from "./resize";

const grid = (rows: string[]): Uint8Array =>
  Uint8Array.from(rows.join("").split(""), Number);
const rows = (pixels: Uint8Array | Uint32Array, width: number): string[] =>
  Array.from({ length: pixels.length / width }, (_, row) =>
    Array.from(pixels.subarray(row * width, (row + 1) * width)).join(""),
  );

describe("anchorOffset", () => {
  test("places the old canvas by the anchor, centring towards the top-left", () => {
    const from = { width: 2, height: 2 };
    const to = { width: 5, height: 4 };
    expect(anchorOffset("top-left", from, to)).toEqual({ x: 0, y: 0 });
    expect(anchorOffset("center", from, to)).toEqual({ x: 1, y: 1 });
    expect(anchorOffset("bottom", from, to)).toEqual({ x: 1, y: 2 });
    expect(anchorOffset("right", from, to)).toEqual({ x: 3, y: 1 });
  });

  test("shrinking gives negative offsets that crop", () => {
    expect(
      anchorOffset(
        "bottom-right",
        { width: 4, height: 4 },
        { width: 2, height: 3 },
      ),
    ).toEqual({ x: -2, y: -1 });
  });
});

describe("resizePixels", () => {
  test("grows with transparent margins", () => {
    const grown = resizePixels(
      grid(["12", "34"]),
      { width: 2, height: 2 },
      { width: 4, height: 3 },
      { x: 1, y: 1 },
    );
    expect(rows(grown, 4)).toEqual(["0000", "0120", "0340"]);
  });

  test("shrinks by cutting off what falls outside", () => {
    const shrunk = resizePixels(
      grid(["123", "456", "789"]),
      { width: 3, height: 3 },
      { width: 2, height: 2 },
      { x: -1, y: -1 },
    );
    expect(rows(shrunk, 2)).toEqual(["56", "89"]);
  });

  test("an offset past the edge leaves the canvas empty", () => {
    const moved = resizePixels(
      grid(["11", "11"]),
      { width: 2, height: 2 },
      { width: 2, height: 2 },
      { x: 5, y: 0 },
    );
    expect(rows(moved, 2)).toEqual(["00", "00"]);
  });
});

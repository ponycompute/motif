import { describe, expect, test } from "bun:test";
import { applyOps } from "../history/transaction";
import { createPalette } from "../sprite/sprite";
import { TARGET, testSprite } from "../test-support";
import { COMPACT_ALPHABET, textGridModeFor } from "./alphabet";
import { decodeRows } from "./decode";
import { encodeRows, formatTextGrid, readRegion } from "./encode";

describe("text grid", () => {
  test("every palette index survives an encode/decode round trip in both modes", () => {
    const compact = {
      width: 62,
      height: 1,
      pixels: Uint8Array.from({ length: 62 }, (_, i) => i),
    };
    expect(encodeRows(compact, "compact")).toEqual([COMPACT_ALPHABET]);
    expect(decodeRows(encodeRows(compact, "compact"), "compact")).toEqual(
      compact,
    );

    const wide = {
      width: 16,
      height: 16,
      pixels: Uint8Array.from({ length: 256 }, (_, i) => i),
    };
    expect(decodeRows(encodeRows(wide, "wide"), "wide")).toEqual(wide);
  });

  test("mode follows palette size", () => {
    expect(textGridModeFor(62)).toBe("compact");
    expect(textGridModeFor(63)).toBe("wide");
  });

  test("formats a region with legend, absolute rulers and row numbers", () => {
    const sprite = testSprite(12, 10);
    applyOps(sprite, [
      {
        type: "rect",
        target: TARGET,
        rect: { x: 8, y: 8, width: 4, height: 2 },
        color: 2,
        filled: true,
      },
      {
        type: "set_pixels",
        target: TARGET,
        pixels: [{ x: 10, y: 9, color: 3 }],
      },
    ]);
    const { rect, grid } = readRegion(sprite, TARGET, {
      x: 7,
      y: 8,
      width: 99,
      height: 99,
    });
    expect(rect).toEqual({ x: 7, y: 8, width: 5, height: 2 });
    expect(formatTextGrid(grid, rect, sprite.palette)).toBe(
      [
        "palette: . transparent | 1 #1a1c2c | 2 #b13e53 | 3 #ffcd75",
        "x     11",
        "   78901",
        "8  .2222",
        "9  .2232",
      ].join("\n"),
    );
  });

  test("formats wide mode with aligned two-character cells", () => {
    const palette = createPalette(Array.from({ length: 70 }, () => "#102030"));
    const grid = { width: 3, height: 1, pixels: Uint8Array.from([0, 10, 70]) };
    const lines = formatTextGrid(grid, { x: 0, y: 0 }, palette).split("\n");
    expect(lines.slice(1)).toEqual(["x   0  1  2", "0  .. 0a 46"]);
  });

  test("decode accepts a newline string, spaced cells and a trailing newline", () => {
    expect(decodeRows("1 2 .\n.a.\n", "compact")).toEqual({
      width: 3,
      height: 2,
      pixels: Uint8Array.from([1, 2, 0, 0, 10, 0]),
    });
  });

  test("decode rejects ragged rows and unknown characters, naming the row", () => {
    expect(() => decodeRows(["12", "123"], "compact")).toThrow(
      /Row 1 has 3 cells but row 0 has 2/,
    );
    expect(() => decodeRows(["1", "0"], "compact")).toThrow(
      /Row 1: "0" is not a grid character/,
    );
    expect(() => decodeRows(["0a zz"], "wide")).toThrow(/Row 0: "zz"/);
    expect(() => decodeRows("", "compact")).toThrow(/no rows/);
  });
});

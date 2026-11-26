import { describe, expect, test } from "bun:test";
import type { Op } from "../ops/op";
import { getCel } from "../sprite/sprite";
import { rows, TARGET, testSprite } from "../test-support";
import { revertPatches } from "./revert";
import { applyOps } from "./transaction";

const EVERY_OP: Op[] = [
  {
    type: "set_pixels",
    target: TARGET,
    pixels: [
      { x: 1, y: 1, color: 2 },
      { x: 6, y: 6, color: 3 },
    ],
  },
  {
    type: "line",
    target: TARGET,
    from: { x: 0, y: 7 },
    to: { x: 7, y: 2 },
    color: 1,
  },
  {
    type: "rect",
    target: TARGET,
    rect: { x: 2, y: 0, width: 5, height: 4 },
    color: 3,
    filled: false,
  },
  {
    type: "ellipse",
    target: TARGET,
    rect: { x: 0, y: 1, width: 7, height: 6 },
    color: 2,
    filled: true,
  },
  { type: "fill", target: TARGET, at: { x: 7, y: 7 }, color: 1 },
  {
    type: "paint_grid",
    target: TARGET,
    at: { x: 5, y: 5 },
    grid: { width: 2, height: 2, pixels: Uint8Array.from([0, 1, 2, 0]) },
  },
];

describe("revertPatches", () => {
  test("reverting the latest edit restores the cel byte for byte, for every op", () => {
    for (const op of EVERY_OP) {
      const sprite = testSprite();
      // Start from a non-empty cel so that "before" is not trivially all zeros.
      applyOps(sprite, [
        {
          type: "rect",
          target: TARGET,
          rect: { x: 1, y: 1, width: 6, height: 6 },
          color: 3,
          filled: true,
        },
      ]);
      const original = getCel(sprite, TARGET).pixels.slice();
      const patches = applyOps(sprite, [op]);
      expect(patches.length).toBe(1);
      const result = revertPatches(sprite, patches);
      expect(getCel(sprite, TARGET).pixels).toEqual(original);
      expect(result.skippedPixels).toBe(0);
    }
  });

  test("a multi-op transaction that overdraws itself reverts exactly", () => {
    const sprite = testSprite();
    const patches = applyOps(sprite, EVERY_OP);
    revertPatches(sprite, patches);
    expect(getCel(sprite, TARGET).pixels.every((pixel) => pixel === 0)).toBe(
      true,
    );
  });

  test("reverting an older edit leaves pixels that were drawn over since", () => {
    const sprite = testSprite(4, 1);
    const agentPatches = applyOps(sprite, [
      {
        type: "line",
        target: TARGET,
        from: { x: 0, y: 0 },
        to: { x: 3, y: 0 },
        color: 1,
      },
    ]);
    applyOps(sprite, [
      {
        type: "set_pixels",
        target: TARGET,
        pixels: [{ x: 2, y: 0, color: 3 }],
      },
    ]);
    const result = revertPatches(sprite, agentPatches);
    expect(rows(sprite)).toEqual(["..3."]);
    expect(result.restoredPixels).toBe(3);
    expect(result.skippedPixels).toBe(1);
  });

  test("a revert can itself be reverted", () => {
    const sprite = testSprite(4, 1);
    const patches = applyOps(sprite, [
      { type: "fill", target: TARGET, at: { x: 0, y: 0 }, color: 2 },
    ]);
    const result = revertPatches(sprite, patches);
    revertPatches(sprite, result.patches);
    expect(rows(sprite)).toEqual(["2222"]);
  });
});

describe("applyOps", () => {
  test("rolls back earlier ops when a later one throws", () => {
    const sprite = testSprite(4, 1);
    expect(() =>
      applyOps(sprite, [
        { type: "fill", target: TARGET, at: { x: 0, y: 0 }, color: 2 },
        { type: "fill", target: TARGET, at: { x: 0, y: 0 }, color: 99 },
      ]),
    ).toThrow();
    expect(rows(sprite)).toEqual(["...."]);
  });
});

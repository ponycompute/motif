import { describe, expect, test } from "bun:test";
import { MotifError } from "../errors";
import { getCel } from "../sprite/sprite";
import { rows, TARGET, testSprite } from "../test-support";
import { applyOp } from "./apply-op";
import type { Op } from "./op";

describe("applyOp", () => {
  test("line includes both endpoints and reports the changed box", () => {
    const sprite = testSprite(5, 3);
    const patch = applyOp(sprite, {
      type: "line",
      target: TARGET,
      from: { x: 0, y: 0 },
      to: { x: 4, y: 2 },
      color: 1,
    });
    expect(rows(sprite)).toEqual(["1....", ".11..", "...11"]);
    expect(patch?.kind === "pixels" && patch.rect).toEqual({
      x: 0,
      y: 0,
      width: 5,
      height: 3,
    });
  });

  test("rect outline and fill", () => {
    const sprite = testSprite(5, 4);
    applyOp(sprite, {
      type: "rect",
      target: TARGET,
      rect: { x: 0, y: 0, width: 4, height: 4 },
      color: 2,
      filled: false,
    });
    expect(rows(sprite)).toEqual(["2222.", "2..2.", "2..2.", "2222."]);
    applyOp(sprite, {
      type: "rect",
      target: TARGET,
      rect: { x: 1, y: 1, width: 2, height: 2 },
      color: 3,
      filled: true,
    });
    expect(rows(sprite)).toEqual(["2222.", "2332.", "2332.", "2222."]);
  });

  test("ellipse is symmetric for even and odd sizes", () => {
    const even = testSprite(6, 6);
    applyOp(even, {
      type: "ellipse",
      target: TARGET,
      rect: { x: 0, y: 0, width: 6, height: 6 },
      color: 1,
      filled: false,
    });
    expect(rows(even)).toEqual([
      ".1111.",
      "1....1",
      "1....1",
      "1....1",
      "1....1",
      ".1111.",
    ]);

    const odd = testSprite(5, 5);
    applyOp(odd, {
      type: "ellipse",
      target: TARGET,
      rect: { x: 0, y: 0, width: 5, height: 5 },
      color: 1,
      filled: true,
    });
    expect(rows(odd)).toEqual([".111.", "11111", "11111", "11111", ".111."]);
  });

  test("fill stops at a different colour and does not leak diagonally", () => {
    const sprite = testSprite(5, 5);
    applyOp(sprite, {
      type: "rect",
      target: TARGET,
      rect: { x: 1, y: 1, width: 3, height: 3 },
      color: 1,
      filled: false,
    });
    applyOp(sprite, {
      type: "fill",
      target: TARGET,
      at: { x: 2, y: 2 },
      color: 3,
    });
    expect(rows(sprite)).toEqual([".....", ".111.", ".131.", ".111.", "....."]);
    applyOp(sprite, {
      type: "fill",
      target: TARGET,
      at: { x: 0, y: 0 },
      color: 2,
    });
    expect(rows(sprite)).toEqual(["22222", "21112", "21312", "21112", "22222"]);
  });

  test("drawing outside the canvas is clipped", () => {
    const sprite = testSprite(3, 3);
    const patch = applyOp(sprite, {
      type: "rect",
      target: TARGET,
      rect: { x: -2, y: 1, width: 10, height: 10 },
      color: 1,
      filled: true,
    });
    expect(rows(sprite)).toEqual(["...", "111", "111"]);
    expect(patch?.kind === "pixels" && patch.rect).toEqual({
      x: 0,
      y: 1,
      width: 3,
      height: 2,
    });
  });

  test("an op that changes nothing returns null", () => {
    const sprite = testSprite();
    const op: Op = {
      type: "fill",
      target: TARGET,
      at: { x: 0, y: 0 },
      color: 0,
    };
    expect(applyOp(sprite, op)).toBeNull();
  });

  test("paint_grid writes transparent cells too", () => {
    const sprite = testSprite(3, 2);
    applyOp(sprite, {
      type: "fill",
      target: TARGET,
      at: { x: 0, y: 0 },
      color: 1,
    });
    applyOp(sprite, {
      type: "paint_grid",
      target: TARGET,
      at: { x: 1, y: 0 },
      grid: { width: 2, height: 2, pixels: Uint8Array.from([2, 0, 0, 3]) },
    });
    expect(rows(sprite)).toEqual(["12.", "1.3"]);
  });

  test("invalid input throws a coded error and leaves the sprite untouched", () => {
    const sprite = testSprite(3, 3);
    const attempts: [Op, string][] = [
      [
        { type: "fill", target: TARGET, at: { x: 0, y: 0 }, color: 9 },
        "invalid_color",
      ],
      [
        {
          type: "fill",
          target: { layer: "L9", frame: "F1" },
          at: { x: 0, y: 0 },
          color: 1,
        },
        "layer_not_found",
      ],
      [
        {
          type: "fill",
          target: { layer: "L1", frame: "F9" },
          at: { x: 0, y: 0 },
          color: 1,
        },
        "frame_not_found",
      ],
      [
        {
          type: "set_pixels",
          target: TARGET,
          pixels: [
            { x: 0, y: 0, color: 1 },
            { x: 0.5, y: 0, color: 1 },
          ],
        },
        "invalid_argument",
      ],
      [
        {
          type: "paint_grid",
          target: TARGET,
          at: { x: 0, y: 0 },
          grid: { width: 2, height: 2, pixels: Uint8Array.from([1, 1, 1]) },
        },
        "invalid_grid",
      ],
    ];
    for (const [op, code] of attempts) {
      let thrown: unknown;
      try {
        applyOp(sprite, op);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(MotifError);
      expect((thrown as MotifError).code).toBe(code as MotifError["code"]);
    }
    expect(getCel(sprite, TARGET).pixels.every((pixel) => pixel === 0)).toBe(
      true,
    );
  });
});

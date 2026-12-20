import { describe, expect, test } from "bun:test";
import { ditherHit, gradientColor, rampBetween, shadeColor } from "./ink";

describe("dither", () => {
  const share = (level: "25" | "50" | "75") => {
    let hits = 0;
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        hits += ditherHit(level, x, y) ? 1 : 0;
      }
    }
    return hits;
  };

  test("lets through the given share of pixels", () => {
    expect(share("25")).toBe(4);
    expect(share("50")).toBe(8);
    expect(share("75")).toBe(12);
    expect(ditherHit("none", 3, 3)).toBe(true);
  });

  test("50% is a checkerboard", () => {
    expect(ditherHit("50", 0, 0)).not.toBe(ditherHit("50", 1, 0));
    expect(ditherHit("50", 0, 0)).not.toBe(ditherHit("50", 0, 1));
    expect(ditherHit("50", 0, 0)).toBe(ditherHit("50", 1, 1));
  });
});

describe("ramps and shading", () => {
  test("rampBetween runs either way and treats transparent as an end only", () => {
    expect(rampBetween(3, 6)).toEqual([3, 4, 5, 6]);
    expect(rampBetween(6, 3)).toEqual([6, 5, 4, 3]);
    expect(rampBetween(5, 0)).toEqual([5, 0]);
    expect(rampBetween(4, 4)).toEqual([4]);
  });

  test("shadeColor steps along the ramp and leaves other colours", () => {
    const ramp = rampBetween(3, 6);
    expect(shadeColor(4, ramp, false)).toBe(5);
    expect(shadeColor(4, ramp, true)).toBe(3);
    expect(shadeColor(6, ramp, false)).toBeNull();
    expect(shadeColor(9, ramp, false)).toBeNull();
  });
});

describe("gradientColor", () => {
  test("runs from the first ramp colour to the last along the drag", () => {
    const ramp = [1, 2, 3];
    const start = { x: 0, y: 0 };
    const end = { x: 10, y: 0 };
    expect(gradientColor(0, 0, start, end, ramp)).toBe(1);
    expect(gradientColor(10, 0, start, end, ramp)).toBe(3);
    expect(gradientColor(20, 5, start, end, ramp)).toBe(3);
    expect(gradientColor(-5, 0, start, end, ramp)).toBe(1);
    const middle = new Set(
      [0, 1, 2, 3].map((y) => gradientColor(5, y, start, end, ramp)),
    );
    expect(middle).toEqual(new Set([2]));
    const between = new Set(
      [0, 1, 2, 3].map((y) => gradientColor(2, y, start, end, ramp)),
    );
    expect(between).toEqual(new Set([1, 2]));
  });
});

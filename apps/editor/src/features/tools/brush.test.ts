import { describe, expect, test } from "bun:test";
import {
  brushFootprint,
  constrainSquare,
  extendPath,
  mirrorPoints,
  pixelPerfect,
  shapePoints,
  stampBrush,
} from "./brush";

const keys = (points: { x: number; y: number }[]): string[] =>
  points.map((point) => `${point.x},${point.y}`).sort();

describe("brushFootprint", () => {
  test("size 1 is the pixel under the pointer", () => {
    expect(brushFootprint(1, "square")).toEqual([{ x: 0, y: 0 }]);
    expect(brushFootprint(1, "circle")).toEqual([{ x: 0, y: 0 }]);
  });

  test("an odd square brush is centred on the pointer", () => {
    const footprint = brushFootprint(3, "square");
    expect(footprint).toHaveLength(9);
    expect(keys(footprint)).toContain("-1,-1");
    expect(keys(footprint)).toContain("1,1");
  });

  test("a round brush leaves out the corners", () => {
    const footprint = brushFootprint(5, "circle");
    expect(keys(footprint)).toContain("0,0");
    expect(keys(footprint)).toContain("-2,0");
    expect(keys(footprint)).not.toContain("-2,-2");
    expect(footprint.length).toBeLessThan(25);
  });

  test("sizes are clamped", () => {
    expect(brushFootprint(0, "square")).toHaveLength(1);
    expect(brushFootprint(100, "square")).toHaveLength(32 * 32);
  });
});

describe("stampBrush", () => {
  test("covers each pixel once where stamps overlap", () => {
    const stamped = stampBrush(
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
      brushFootprint(2, "square"),
    );
    expect(stamped).toHaveLength(6);
    expect(new Set(keys(stamped)).size).toBe(6);
  });
});

describe("pixelPerfect", () => {
  test("drops the corner of an L-shaped step", () => {
    const path = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ];
    expect(pixelPerfect(path)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
    ]);
  });

  test("keeps straight runs and diagonals as they are", () => {
    const straight = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ];
    expect(pixelPerfect(straight)).toEqual(straight);
    const diagonal = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
    ];
    expect(pixelPerfect(diagonal)).toEqual(diagonal);
  });
});

describe("extendPath", () => {
  test("skips a point that repeats the last one", () => {
    const path = [{ x: 0, y: 0 }];
    extendPath(path, [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]);
    expect(path).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]);
  });
});

describe("mirrorPoints", () => {
  test("reflects across the centre lines that are on", () => {
    const point = [{ x: 1, y: 2 }];
    expect(keys(mirrorPoints(point, 8, 6, { x: true, y: false }))).toEqual(
      keys([
        { x: 1, y: 2 },
        { x: 6, y: 2 },
      ]),
    );
    expect(mirrorPoints(point, 8, 6, { x: true, y: true })).toHaveLength(4);
    expect(mirrorPoints(point, 8, 6, { x: false, y: false })).toEqual(point);
  });

  test("a point on the mirror line is not doubled", () => {
    expect(mirrorPoints([{ x: 2, y: 0 }], 5, 5, { x: true, y: false })).toEqual(
      [{ x: 2, y: 0 }],
    );
  });
});

describe("shapes", () => {
  test("constrainSquare makes the drag box square in the drag's direction", () => {
    expect(constrainSquare({ x: 5, y: 5 }, { x: 8, y: 6 })).toEqual({
      x: 8,
      y: 8,
    });
    expect(constrainSquare({ x: 5, y: 5 }, { x: 4, y: 1 })).toEqual({
      x: 1,
      y: 1,
    });
  });

  test("an ellipse sits inside the dragged box, wherever the box is", () => {
    const outline = shapePoints(
      "ellipse",
      { x: 10, y: 10 },
      { x: 14, y: 14 },
      false,
    );
    for (const point of outline) {
      expect(point.x).toBeGreaterThanOrEqual(10);
      expect(point.x).toBeLessThanOrEqual(14);
    }
    expect(keys(outline)).toContain("12,10");
    expect(keys(outline)).not.toContain("12,12");
    const filled = shapePoints(
      "ellipse",
      { x: 10, y: 10 },
      { x: 14, y: 14 },
      true,
    );
    expect(keys(filled)).toContain("12,12");
  });

  test("a filled rectangle covers its whole box", () => {
    expect(
      shapePoints("rect", { x: 0, y: 0 }, { x: 2, y: 1 }, true),
    ).toHaveLength(6);
    expect(
      shapePoints("rect", { x: 0, y: 0 }, { x: 2, y: 2 }, false),
    ).toHaveLength(8);
  });
});

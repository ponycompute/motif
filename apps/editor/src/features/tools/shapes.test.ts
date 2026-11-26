import { describe, expect, test } from "bun:test";
import { linePoints, rectOutlinePoints } from "./shapes";

const keys = (points: { x: number; y: number }[]): string[] =>
  points.map((point) => `${point.x},${point.y}`).sort();

describe("rectOutlinePoints", () => {
  test("lists each outline pixel once, whichever corner the drag started from", () => {
    const outline = rectOutlinePoints({ x: 3, y: 2 }, { x: 0, y: 0 });
    expect(outline).toHaveLength(10);
    expect(new Set(keys(outline)).size).toBe(10);
    expect(keys(outline)).not.toContain("1,1");
  });

  test("a one-pixel-wide rectangle is a line, not a doubled one", () => {
    expect(rectOutlinePoints({ x: 2, y: 0 }, { x: 2, y: 3 })).toHaveLength(4);
    expect(rectOutlinePoints({ x: 0, y: 5 }, { x: 0, y: 5 })).toHaveLength(1);
  });
});

describe("linePoints", () => {
  test("includes both ends", () => {
    const line = linePoints({ x: 0, y: 0 }, { x: 3, y: 1 });
    expect(line[0]).toEqual({ x: 0, y: 0 });
    expect(line.at(-1)).toEqual({ x: 3, y: 1 });
  });
});

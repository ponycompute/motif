import { describe, expect, test } from "bun:test";
import { fitScale, stepZoom, zoomAt } from "./viewport";

describe("viewport", () => {
  test("fitScale leaves a margin and never goes below 1", () => {
    expect(fitScale(800, 600, 32, 32)).toBe(15);
    expect(fitScale(100, 100, 512, 512)).toBe(1);
  });

  test("stepZoom moves to the neighbouring level from anywhere", () => {
    expect(stepZoom(8, 1)).toBe(10);
    expect(stepZoom(8, -1)).toBe(6);
    expect(stepZoom(15, 1)).toBe(16);
    expect(stepZoom(15, -1)).toBe(12);
    expect(stepZoom(64, 1)).toBe(64);
    expect(stepZoom(1, -1)).toBe(1);
  });

  test("zoomAt keeps the point under the cursor in place", () => {
    const before = { scale: 4, panX: 10, panY: -20 };
    const cursor = { x: 50, y: 30 };
    const after = zoomAt(before, 8, cursor);
    // The sprite coordinate under the cursor is the same before and after.
    const spriteX = (view: typeof before) =>
      (cursor.x - view.panX) / view.scale;
    const spriteY = (view: typeof before) =>
      (cursor.y - view.panY) / view.scale;
    expect(spriteX(after)).toBeCloseTo(spriteX(before));
    expect(spriteY(after)).toBeCloseTo(spriteY(before));
  });
});

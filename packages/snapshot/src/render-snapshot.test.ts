import { describe, expect, test } from "bun:test";
import { applyOps, createSprite } from "@motif/core";
import { renderSnapshot } from "./render-snapshot";

function sprite() {
  const created = createSprite({
    id: "s",
    name: "s",
    width: 4,
    height: 2,
    palette: ["#ff0000"],
  });
  applyOps(created, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [{ x: 1, y: 0, color: 1 }],
    },
  ]);
  return created;
}

function pixel(
  snapshot: { rgba: Uint8ClampedArray; width: number },
  x: number,
  y: number,
) {
  const offset = (y * snapshot.width + x) * 4;
  return [...snapshot.rgba.subarray(offset, offset + 4)];
}

describe("renderSnapshot", () => {
  test("without a grid it is a plain nearest-neighbour enlargement over a checkerboard", () => {
    const snapshot = renderSnapshot(sprite(), {
      frame: "F1",
      scale: 4,
      grid: false,
    });
    expect([snapshot.width, snapshot.height]).toEqual([16, 8]);
    expect(pixel(snapshot, 4, 0)).toEqual([255, 0, 0, 255]);
    expect(pixel(snapshot, 7, 3)).toEqual([255, 0, 0, 255]);
    expect(pixel(snapshot, 0, 0)).toEqual([200, 200, 200, 255]);
    expect(pixel(snapshot, 2, 0)).toEqual([152, 152, 152, 255]);
  });

  test("with a grid it adds margins and reports where labels fall", () => {
    const snapshot = renderSnapshot(sprite(), { frame: "F1", scale: 32 });
    expect(snapshot.labelStep).toBe(1);
    expect(snapshot.width).toBeGreaterThan(4 * 32);
    expect(snapshot.height).toBeGreaterThan(2 * 32);
    const marginLeft = snapshot.width - 4 * 32;
    const marginTop = snapshot.height - 2 * 32;
    expect(pixel(snapshot, marginLeft + 32 + 16, marginTop + 16)).toEqual([
      255, 0, 0, 255,
    ]);
    expect(pixel(snapshot, 0, snapshot.height - 1)).toEqual([24, 24, 28, 255]);
  });

  test("crops to the requested region, clipped to the canvas", () => {
    const snapshot = renderSnapshot(sprite(), {
      frame: "F1",
      rect: { x: 1, y: 0, width: 99, height: 1 },
      scale: 2,
      grid: false,
    });
    expect(snapshot.rect).toEqual({ x: 1, y: 0, width: 3, height: 1 });
    expect(pixel(snapshot, 0, 0)).toEqual([255, 0, 0, 255]);
  });

  test("rejects a region outside the canvas", () => {
    expect(() =>
      renderSnapshot(sprite(), {
        frame: "F1",
        rect: { x: 10, y: 10, width: 2, height: 2 },
      }),
    ).toThrow(/outside the 4x2 canvas/);
  });
});

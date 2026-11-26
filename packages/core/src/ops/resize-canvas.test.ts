import { describe, expect, test } from "bun:test";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { celKey, createSprite } from "../sprite/sprite";

const L1F1 = celKey({ layer: "L1", frame: "F1" });

function sprite() {
  const created = createSprite({
    id: "s",
    name: "s",
    width: 4,
    height: 4,
    palette: ["#ff0000", "#00ff00"],
  });
  applyOps(created, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [{ x: 0, y: 0, color: 1 }],
    },
  ]);
  return created;
}

describe("resize_canvas", () => {
  test("resizes every cel around the anchor and undoes exactly", () => {
    const subject = sprite();
    applyOps(subject, [{ type: "add_frame" }]);
    const patches = applyOps(subject, [
      { type: "resize_canvas", width: 6, height: 5, anchor: "bottom-right" },
    ]);
    expect(subject.width).toBe(6);
    expect(subject.height).toBe(5);
    for (const cel of subject.cels.values()) {
      expect(cel.pixels).toHaveLength(30);
    }
    // The red pixel at 0,0 moved by the anchor offset (2, 1).
    expect(subject.cels.get(L1F1)?.pixels[1 * 6 + 2]).toBe(1);

    revertPatches(subject, patches);
    expect(subject.width).toBe(4);
    expect(subject.cels.get(L1F1)?.pixels).toHaveLength(16);
    expect(subject.cels.get(L1F1)?.pixels[0]).toBe(1);
  });

  test("the same size changes nothing", () => {
    expect(
      applyOps(sprite(), [{ type: "resize_canvas", width: 4, height: 4 }]),
    ).toEqual([]);
  });

  test("rejects sizes out of range", () => {
    expect(() =>
      applyOps(sprite(), [{ type: "resize_canvas", width: 0, height: 4 }]),
    ).toThrow(/width must be an integer/);
  });

  test("will not undo a resize that has been drawn on since", () => {
    const subject = sprite();
    const resize = applyOps(subject, [
      { type: "resize_canvas", width: 8, height: 8 },
    ]);
    applyOps(subject, [
      {
        type: "set_pixels",
        target: { layer: "L1", frame: "F1" },
        pixels: [{ x: 7, y: 7, color: 2 }],
      },
    ]);
    expect(() => revertPatches(subject, resize)).toThrow(
      /drawn since the canvas was resized/,
    );
    expect(subject.width).toBe(8);
  });

  test("an older drawing is left alone when reverted after a resize", () => {
    const subject = createSprite({
      id: "s",
      name: "s",
      width: 4,
      height: 4,
      palette: ["#ff0000"],
    });
    const drawing = applyOps(subject, [
      {
        type: "set_pixels",
        target: { layer: "L1", frame: "F1" },
        pixels: [{ x: 1, y: 1, color: 1 }],
      },
    ]);
    applyOps(subject, [
      { type: "resize_canvas", width: 8, height: 8, anchor: "top-left" },
    ]);
    const result = revertPatches(subject, drawing);
    expect(result.restoredPixels).toBe(0);
    expect(result.skippedPixels).toBe(1);
    expect(subject.cels.get(L1F1)?.pixels[1 * 8 + 1]).toBe(1);
  });
});

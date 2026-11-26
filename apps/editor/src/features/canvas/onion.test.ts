import { describe, expect, test } from "bun:test";
import { applyOps, createSprite } from "@motif/core";
import { composeOnion, onionFrames } from "./onion";

describe("onionFrames", () => {
  test("lists the frames in range, farthest first, and stops at the ends", () => {
    expect(onionFrames(5, 2, { before: 2, after: 1 })).toEqual([
      { index: 0, distance: 2, side: "before" },
      { index: 1, distance: 1, side: "before" },
      { index: 3, distance: 1, side: "after" },
    ]);
    expect(onionFrames(3, 0, { before: 2, after: 0 })).toEqual([]);
  });
});

describe("composeOnion", () => {
  const sprite = createSprite({
    id: "s",
    name: "s",
    width: 1,
    height: 1,
    palette: ["#ffffff"],
  });
  applyOps(sprite, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [{ x: 0, y: 0, color: 1 }],
    },
    { type: "add_frame" },
  ]);

  test("the previous frame shows at the chosen opacity", () => {
    const image = composeOnion(sprite, 1, {
      before: 1,
      after: 0,
      opacity: 0.5,
      tint: false,
    });
    expect(Array.from(image ?? [])).toEqual([255, 255, 255, 128]);
  });

  test("tinting turns earlier frames red", () => {
    const image = composeOnion(sprite, 1, {
      before: 1,
      after: 0,
      opacity: 1,
      tint: true,
    });
    expect(image?.[0]).toBe(255);
    expect(image?.[2]).toBeLessThan(150);
  });

  test("nothing to show on the first frame", () => {
    expect(
      composeOnion(sprite, 0, { before: 1, after: 0, opacity: 1, tint: false }),
    ).toBeNull();
  });
});

import { expect, test } from "bun:test";
import { applyOps } from "../history/transaction";
import { TARGET, testSprite } from "../test-support";
import {
  analyzeFrame,
  compositeIndices,
  diffFrames,
  diffMask,
  unusedPaletteIndices,
} from "./analyze";

function spriteWithTwoFrames() {
  const sprite = testSprite(6, 4);
  applyOps(sprite, [
    {
      type: "rect",
      target: TARGET,
      rect: { x: 1, y: 1, width: 2, height: 2 },
      color: 1,
      filled: true,
    },
    { type: "set_pixels", target: TARGET, pixels: [{ x: 5, y: 0, color: 2 }] },
    { type: "add_frame", copyOf: "F1" },
    {
      type: "shift",
      target: { layer: "L1", frame: "F2" },
      rect: { x: 1, y: 1, width: 2, height: 2 },
      dx: 1,
      dy: 0,
    },
  ]);
  return sprite;
}

test("analyzeFrame finds bounds, colour use and stray pixels", () => {
  const sprite = spriteWithTwoFrames();
  const analysis = analyzeFrame(sprite, "F1");
  expect(analysis.bounds).toEqual({ x: 1, y: 0, width: 5, height: 3 });
  expect(analysis.opaquePixels).toBe(5);
  expect(analysis.colors).toEqual([
    { index: 1, count: 4 },
    { index: 2, count: 1 },
  ]);
  expect(analysis.isolatedPixels).toEqual([{ x: 5, y: 0 }]);
  expect(analysis.lonePixels).toEqual([]);
});

test("a pixel unlike its neighbours is lone but not isolated", () => {
  const sprite = testSprite(3, 3);
  applyOps(sprite, [
    {
      type: "rect",
      target: TARGET,
      rect: { x: 0, y: 0, width: 3, height: 3 },
      color: 1,
      filled: true,
    },
    { type: "set_pixels", target: TARGET, pixels: [{ x: 1, y: 1, color: 3 }] },
  ]);
  const analysis = analyzeFrame(sprite, "F1");
  expect(analysis.isolatedPixels).toEqual([]);
  expect(analysis.lonePixels).toEqual([{ x: 1, y: 1 }]);
});

test("diffFrames reports what moved, and nothing for identical frames", () => {
  const sprite = spriteWithTwoFrames();
  expect(diffFrames(sprite, "F1", "F2")).toEqual({
    from: "F1",
    to: "F2",
    changedPixels: 4,
    bounds: { x: 1, y: 1, width: 3, height: 2 },
  });
  expect(diffFrames(sprite, "F1", "F1").bounds).toBeNull();
  const mask = diffMask(sprite, "F1", "F2");
  expect([...mask.slice(6, 12)]).toEqual([0, 1, 0, 1, 0, 0]);
});

test("compositeIndices shows the top visible layer and skips hidden ones", () => {
  const sprite = testSprite(2, 1);
  applyOps(sprite, [
    {
      type: "set_pixels",
      target: TARGET,
      pixels: [
        { x: 0, y: 0, color: 1 },
        { x: 1, y: 0, color: 1 },
      ],
    },
    { type: "add_layer" },
    {
      type: "set_pixels",
      target: { layer: "L2", frame: "F1" },
      pixels: [{ x: 1, y: 0, color: 3 }],
    },
  ]);
  expect([...compositeIndices(sprite, "F1")]).toEqual([1, 3]);
  applyOps(sprite, [{ type: "update_layer", layer: "L2", visible: false }]);
  expect([...compositeIndices(sprite, "F1")]).toEqual([1, 1]);
});

test("unusedPaletteIndices lists colours no cel uses", () => {
  const sprite = spriteWithTwoFrames();
  expect(unusedPaletteIndices(sprite)).toEqual([3]);
});

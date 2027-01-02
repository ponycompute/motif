import { describe, expect, test } from "bun:test";
import { flattenFrame } from "../compose/flatten";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { serializeSprite } from "../serialize/sprite-json";
import { packHex } from "../sprite/color-mode";
import type { CelKey, Sprite } from "../sprite/sprite";
import { testSprite } from "../test-support";
import { mergeDownProblem, mergeLayerOps } from "./merge-layers";
import type { Op } from "./op";

const dot = (layer: string, x: number, color: number, frame = "F1"): Op => ({
  type: "set_pixels",
  target: { layer, frame },
  pixels: [{ x, y: 0, color }],
});

const pixels = (sprite: Sprite, key: CelKey) => [
  ...(sprite.cels.get(key)?.pixels ?? []),
];

const ids = (sprite: Sprite) =>
  sprite.layers.map((layer) =>
    layer.parent ? `${layer.id}<${layer.parent}` : layer.id,
  );

/** Applies the ops, checks that undoing them restores everything, and applies them again. */
function applyAndCheckUndo(sprite: Sprite, ops: Op[]): void {
  const before = serializeSprite(sprite);
  const { patches: redo } = revertPatches(sprite, applyOps(sprite, ops));
  expect(serializeSprite(sprite)).toEqual(before);
  revertPatches(sprite, redo);
}

/** Every channel within `slack` of what it was: merging rounds to whole colours once more. */
function expectSamePicture(
  sprite: Sprite,
  before: Uint8ClampedArray,
  slack = 0,
  frame = "F1",
): void {
  flattenFrame(sprite, frame).forEach((value, index) => {
    expect(Math.abs(value - before[index])).toBeLessThanOrEqual(slack);
  });
}

describe("duplicate_layer", () => {
  test("copies every frame to right above, and the copy is drawn on alone", () => {
    const sprite = testSprite(2, 1);
    applyOps(sprite, [
      dot("L1", 0, 1),
      { type: "add_frame" },
      dot("L1", 1, 2, "F2"),
      { type: "add_layer" },
      { type: "update_layer", layer: "L1", opacity: 0.5, blendMode: "screen" },
    ]);
    applyAndCheckUndo(sprite, [{ type: "duplicate_layer", layer: "L1" }]);
    expect(ids(sprite)).toEqual(["L1", "L3", "L2"]);
    expect(sprite.layers[1]).toMatchObject({
      name: "Layer 1 copy",
      opacity: 0.5,
      blendMode: "screen",
    });
    applyOps(sprite, [dot("L3", 1, 3)]);
    expect(pixels(sprite, "L3:F1")).toEqual([1, 3]);
    expect(pixels(sprite, "L1:F1")).toEqual([1, 0]);
    expect(pixels(sprite, "L3:F2")).toEqual([0, 2]);
  });

  test("linked cels are linked to each other in the copy, not to the original", () => {
    const sprite = testSprite(1, 1);
    applyOps(sprite, [
      { type: "add_frame", copyOf: "F1", linked: true },
      { type: "add_frame" },
    ]);
    applyAndCheckUndo(sprite, [{ type: "duplicate_layer", layer: "L1" }]);
    const cel = (key: CelKey) => sprite.cels.get(key);
    expect(cel("L2:F1")).toBe(cel("L2:F2"));
    expect(cel("L2:F1")).not.toBe(cel("L2:F3"));
    expect(cel("L2:F1")).not.toBe(cel("L1:F1"));
  });

  test("a group is copied with everything in it, nested groups too", () => {
    const sprite = testSprite(1, 1);
    applyOps(sprite, [
      { type: "add_layer", group: true },
      { type: "add_layer", group: true, parent: "L2" },
      { type: "add_layer", parent: "L3" },
      dot("L4", 0, 2),
    ]);
    applyAndCheckUndo(sprite, [
      { type: "duplicate_layer", layer: "L2", name: "Twin" },
    ]);
    expect(ids(sprite)).toEqual([
      "L1",
      "L4<L3",
      "L3<L2",
      "L2",
      "L6<L7",
      "L7<L5",
      "L5",
    ]);
    expect(sprite.layers.map((layer) => layer.name).slice(4)).toEqual([
      "Layer 4",
      "Group 3",
      "Twin",
    ]);
    expect(pixels(sprite, "L6:F1")).toEqual([2]);
  });

  test("a tilemap's copy uses the same tiles; cel notes come along, a background flag does not", () => {
    const sprite = testSprite(4, 2);
    applyOps(sprite, [
      { type: "add_tileset", tileWidth: 2, tileHeight: 2 },
      { type: "add_layer", tileset: "T1" },
      dot("L2", 0, 1),
    ]);
    sprite.celUserData = { "L2:F1": { text: "note" } };
    sprite.layers[0].asepriteFlags = 14;
    applyAndCheckUndo(sprite, [
      { type: "duplicate_layer", layer: "L2" },
      { type: "duplicate_layer", layer: "L1" },
    ]);
    expect(sprite.tilemaps["L3:F1"]).toEqual(sprite.tilemaps["L2:F1"]);
    expect(sprite.tilesets[0].tiles).toHaveLength(2);
    expect(sprite.celUserData?.["L3:F1"]).toEqual({ text: "note" });
    expect(sprite.layers[0].asepriteFlags).toBe(14);
    expect(sprite.layers[1].asepriteFlags).toBeUndefined();
    applyOps(sprite, [dot("L3", 1, 2)]);
    expect(pixels(sprite, "L2:F1").slice(0, 2)).toEqual([1, 2]);
  });

  test("refuses to go past the layer limit", () => {
    const sprite = testSprite(1, 1);
    applyOps(
      sprite,
      Array.from({ length: 63 }, (): Op => ({ type: "add_layer" })),
    );
    expect(() =>
      applyOps(sprite, [{ type: "duplicate_layer", layer: "L1" }]),
    ).toThrow(/at most 64/);
  });
});

describe("merge_down", () => {
  test("draws the upper layer over the lower on every frame and keeps palette indices", () => {
    const sprite = testSprite(3, 1);
    applyOps(sprite, [
      // The same colour twice: pixels must keep the index they were drawn with.
      { type: "add_palette_colors", colors: ["#b13e53"] },
      dot("L1", 0, 4),
      dot("L1", 1, 1),
      { type: "add_layer", name: "Top" },
      dot("L2", 1, 4),
      dot("L2", 2, 2),
      { type: "add_frame" },
      dot("L2", 0, 3, "F2"),
    ]);
    const before = flattenFrame(sprite, "F1");
    applyAndCheckUndo(
      sprite,
      mergeLayerOps(sprite, { type: "merge_down", layer: "L2" }).ops,
    );
    expect(ids(sprite)).toEqual(["L1"]);
    expect(sprite.layers[0].name).toBe("Layer 1");
    expect(pixels(sprite, "L1:F1")).toEqual([4, 4, 2]);
    expect(pixels(sprite, "L1:F2")).toEqual([3, 0, 0]);
    expect(sprite.cels.size).toBe(2);
    expect(sprite.palette.colors).toHaveLength(5);
    expectSamePicture(sprite, before);
  });

  test("opacity and blending are drawn in, with the mixed colours added to the palette", () => {
    const sprite = testSprite(3, 1);
    applyOps(sprite, [
      dot("L1", 0, 2),
      dot("L1", 1, 2),
      { type: "update_layer", layer: "L1", opacity: 0.8 },
      { type: "add_layer" },
      dot("L2", 1, 3),
      dot("L2", 2, 3),
      { type: "update_layer", layer: "L2", opacity: 0.4 },
    ]);
    const before = flattenFrame(sprite, "F1");
    const { ops, colorsLost } = mergeLayerOps(sprite, {
      type: "merge_down",
      layer: "L2",
    });
    expect(colorsLost).toBe(0);
    applyAndCheckUndo(sprite, ops);
    expect(sprite.layers[0].opacity).toBe(1);
    expect(sprite.palette.colors).toHaveLength(7);
    expectSamePicture(sprite, before, 1);
  });

  test("a full palette takes the nearest colour and says how many were lost", () => {
    const sprite = testSprite(1, 1);
    applyOps(sprite, [
      {
        type: "add_palette_colors",
        colors: Array.from(
          { length: 252 },
          (_, index) => `#0000${index.toString(16).padStart(2, "0")}`,
        ),
      },
      dot("L1", 0, 2),
      { type: "add_layer" },
      dot("L2", 0, 3),
      { type: "update_layer", layer: "L2", opacity: 0.9 },
    ]);
    const { ops, colorsLost } = mergeLayerOps(sprite, {
      type: "merge_down",
      layer: "L2",
    });
    expect(ops).toHaveLength(1);
    expect(colorsLost).toBe(1);
    applyOps(sprite, ops);
    expect(pixels(sprite, "L1:F1")).toEqual([3]);
  });

  test("rgb keeps the exact mix, and multiply over multiply stays multiplied on what is below", () => {
    const sprite = testSprite(1, 1);
    applyOps(sprite, [
      { type: "set_color_mode", mode: "rgb" },
      dot("L1", 0, packHex("#c0a080")),
      { type: "add_layer" },
      dot("L2", 0, packHex("#8080ff")),
      { type: "update_layer", layer: "L2", blendMode: "multiply" },
      { type: "add_layer" },
      dot("L3", 0, packHex("#ff8040")),
      { type: "update_layer", layer: "L3", blendMode: "multiply" },
    ]);
    const before = flattenFrame(sprite, "F1");
    applyAndCheckUndo(sprite, [{ type: "merge_down", layer: "L3" }]);
    expect(sprite.layers[1].blendMode).toBe("multiply");
    expectSamePicture(sprite, before, 1);
  });

  test("frames linked on both layers stay linked", () => {
    const sprite = testSprite(1, 1);
    applyOps(sprite, [
      { type: "add_layer" },
      dot("L2", 0, 1),
      { type: "add_frame", copyOf: "F1", linked: true },
      { type: "add_frame", copyOf: "F1" },
    ]);
    applyAndCheckUndo(sprite, [{ type: "merge_down", layer: "L2" }]);
    const cel = (key: CelKey) => sprite.cels.get(key);
    expect(cel("L1:F1")).toBe(cel("L1:F2"));
    expect(cel("L1:F1")).not.toBe(cel("L1:F3"));
    expect(pixels(sprite, "L1:F3")).toEqual([1]);
  });

  test("merging into a tilemap leaves its tiles alone and makes an ordinary layer", () => {
    const sprite = testSprite(4, 2);
    applyOps(sprite, [
      { type: "add_tileset", tileWidth: 2, tileHeight: 2 },
      { type: "add_layer", tileset: "T1" },
      dot("L2", 0, 1),
      { type: "add_layer" },
      dot("L3", 1, 2),
    ]);
    const tiles = structuredClone(sprite.tilesets[0].tiles);
    applyAndCheckUndo(sprite, [{ type: "merge_down", layer: "L3" }]);
    expect(sprite.layers[1].tileset).toBeUndefined();
    expect(sprite.tilemaps).toEqual({});
    expect(sprite.tilesets[0].tiles).toEqual(tiles);
    expect(pixels(sprite, "L2:F1").slice(0, 2)).toEqual([1, 2]);
  });

  test("says why two layers cannot be merged, and then changes nothing", () => {
    const sprite = testSprite(1, 1);
    applyOps(sprite, [
      { type: "add_layer", group: true },
      { type: "add_layer", parent: "L2" },
      { type: "add_layer" },
      { type: "add_layer" },
    ]);
    const problem = (layer: string) => mergeDownProblem(sprite.layers, layer);
    expect(problem("L1")).toMatch(/no layer right below/);
    expect(problem("L2")).toMatch(/not a group/);
    expect(problem("L3")).toMatch(/no layer right below/);
    expect(problem("L4")).toMatch(/is a group/);
    expect(problem("L5")).toBeNull();
    applyOps(sprite, [{ type: "update_layer", layer: "L4", visible: false }]);
    expect(problem("L5")).toMatch(/"Layer 4" is hidden/);
    expect(() =>
      applyOps(sprite, [{ type: "merge_down", layer: "L5" }]),
    ).toThrow(/is hidden/);
    applyOps(sprite, [
      { type: "update_layer", layer: "L4", visible: true, reference: true },
    ]);
    expect(problem("L5")).toMatch(/"Layer 4" is a reference layer/);
    expect(sprite.layers).toHaveLength(5);
  });
});

describe("merge_group", () => {
  test("the group becomes a layer that looks the same, without its hidden layers", () => {
    const sprite = testSprite(3, 1);
    applyOps(sprite, [
      dot("L1", 0, 1),
      { type: "add_layer", group: true },
      { type: "add_layer", parent: "L2" },
      dot("L3", 0, 2),
      dot("L3", 1, 2),
      { type: "add_layer", group: true, parent: "L2" },
      { type: "add_layer", parent: "L4" },
      dot("L5", 1, 3),
      { type: "add_layer", parent: "L2" },
      dot("L6", 2, 3),
      { type: "update_layer", layer: "L6", visible: false },
      { type: "update_layer", layer: "L2", opacity: 0.5 },
      { type: "add_layer" },
    ]);
    const before = flattenFrame(sprite, "F1");
    applyAndCheckUndo(sprite, [{ type: "merge_group", layer: "L2" }]);
    expect(ids(sprite)).toEqual(["L1", "L2", "L7"]);
    expect(sprite.layers[1]).toEqual({
      id: "L2",
      name: "Group 2",
      visible: true,
      opacity: 0.5,
    });
    expect(pixels(sprite, "L2:F1")).toEqual([2, 3, 0]);
    expect([...sprite.cels.keys()].sort()).toEqual(["L1:F1", "L2:F1", "L7:F1"]);
    expectSamePicture(sprite, before);
  });

  test("an empty group becomes an empty layer; a layer is refused", () => {
    const sprite = testSprite(1, 1);
    applyOps(sprite, [{ type: "add_layer", group: true }]);
    expect(() =>
      applyOps(sprite, [{ type: "merge_group", layer: "L1" }]),
    ).toThrow(/is not a group/);
    applyAndCheckUndo(sprite, [{ type: "merge_group", layer: "L2" }]);
    expect(pixels(sprite, "L2:F1")).toEqual([0]);
  });
});

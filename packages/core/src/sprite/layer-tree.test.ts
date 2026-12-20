import { describe, expect, test } from "bun:test";
import { compositeIndices } from "../analyze/analyze";
import { blendColor } from "../compose/blend";
import { flattenFrame, flattenFrameReference } from "../compose/flatten";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { deserializeSprite, serializeSprite } from "../serialize/sprite-json";
import { testSprite } from "../test-support";
import { layerStep } from "./layer-tree";
import { celKey, type Sprite } from "./sprite";

const ids = (sprite: Sprite) =>
  sprite.layers.map((layer) =>
    layer.parent ? `${layer.id}<${layer.parent}` : layer.id,
  );

/** L1 at the bottom, then group L2 holding L3 and L4 (L4 on top). */
function grouped(): Sprite {
  const sprite = testSprite(2, 1);
  applyOps(sprite, [
    { type: "add_layer", group: true },
    { type: "add_layer", parent: "L2" },
    { type: "add_layer", parent: "L2" },
  ]);
  return sprite;
}

describe("layer groups", () => {
  test("layers added to a group go on top of its contents; groups have no cels", () => {
    const sprite = grouped();
    expect(ids(sprite)).toEqual(["L1", "L3<L2", "L4<L2", "L2"]);
    expect(sprite.layers[3].name).toBe("Group 2");
    expect(sprite.cels.has(celKey({ layer: "L2", frame: "F1" }))).toBe(false);
    applyOps(sprite, [{ type: "add_frame" }]);
    expect(sprite.cels.has(celKey({ layer: "L2", frame: "F2" }))).toBe(false);
    expect(sprite.cels.has(celKey({ layer: "L3", frame: "F2" }))).toBe(true);
  });

  test("drawing on a group is refused", () => {
    expect(() =>
      applyOps(grouped(), [
        {
          type: "set_pixels",
          target: { layer: "L2", frame: "F1" },
          pixels: [{ x: 0, y: 0, color: 1 }],
        },
      ]),
    ).toThrow(/is a group/);
  });

  test("a layer cannot be put where it splits a group", () => {
    const sprite = grouped();
    expect(() =>
      applyOps(sprite, [{ type: "move_layer", layer: "L1", index: 2 }]),
    ).toThrow(/sit together/);
    expect(() =>
      applyOps(sprite, [{ type: "add_layer", parent: "L1" }]),
    ).toThrow(/not a group/);
  });

  test("moving a group takes its contents; removing it removes them, and undo restores", () => {
    const sprite = grouped();
    applyOps(sprite, [{ type: "move_layer", layer: "L2", index: 0 }]);
    expect(ids(sprite)).toEqual(["L3<L2", "L4<L2", "L2", "L1"]);
    const patches = applyOps(sprite, [{ type: "remove_layer", layer: "L2" }]);
    expect(ids(sprite)).toEqual(["L1"]);
    expect(sprite.cels.size).toBe(1);
    revertPatches(sprite, patches);
    expect(ids(sprite)).toEqual(["L3<L2", "L4<L2", "L2", "L1"]);
    expect(sprite.cels.size).toBe(3);
  });

  test("move_layer with a parent moves layers in and out of groups", () => {
    const sprite = grouped();
    applyOps(sprite, [
      { type: "move_layer", layer: "L1", index: 2, parent: "L2" },
    ]);
    expect(ids(sprite)).toEqual(["L3<L2", "L4<L2", "L1<L2", "L2"]);
    applyOps(sprite, [
      { type: "move_layer", layer: "L4", index: 3, parent: null },
    ]);
    expect(ids(sprite)).toEqual(["L3<L2", "L1<L2", "L2", "L4"]);
  });

  test("layerStep walks into and out of groups", () => {
    const sprite = grouped();
    const step = (id: string, direction: 1 | -1) => {
      const move = layerStep(sprite.layers, id, direction);
      if (move) {
        applyOps(sprite, [{ type: "move_layer", layer: id, ...move }]);
      }
      return ids(sprite);
    };
    expect(step("L1", 1)).toEqual(["L1<L2", "L3<L2", "L4<L2", "L2"]);
    expect(step("L1", -1)).toEqual(["L1", "L3<L2", "L4<L2", "L2"]);
    expect(step("L1", -1)).toEqual(["L1", "L3<L2", "L4<L2", "L2"]);
    expect(step("L4", 1)).toEqual(["L1", "L3<L2", "L2", "L4"]);
    expect(step("L4", -1)).toEqual(["L1", "L3<L2", "L4<L2", "L2"]);
    expect(step("L2", -1)).toEqual(["L3<L2", "L4<L2", "L2", "L1"]);
    expect(step("L2", 1)).toEqual(["L1", "L3<L2", "L4<L2", "L2"]);
  });

  test("groups and blend modes survive saving", () => {
    const sprite = grouped();
    applyOps(sprite, [
      { type: "update_layer", layer: "L3", blendMode: "multiply" },
    ]);
    const copy = deserializeSprite(serializeSprite(sprite));
    expect(copy.layers).toEqual(sprite.layers);
  });

  test("an unknown blend mode is refused; normal clears it", () => {
    const sprite = grouped();
    expect(() =>
      applyOps(sprite, [
        // @ts-expect-error: not a blend mode
        { type: "update_layer", layer: "L3", blendMode: "glow" },
      ]),
    ).toThrow(/blendMode/);
    applyOps(sprite, [
      { type: "update_layer", layer: "L3", blendMode: "screen" },
      { type: "update_layer", layer: "L3", blendMode: "normal" },
    ]);
    expect(sprite.layers[1].blendMode).toBeUndefined();
  });
});

describe("compositing groups and blend modes", () => {
  // Palette: 1 #1a1c2c, 2 #b13e53, 3 #ffcd75.
  function painted(): Sprite {
    const sprite = grouped();
    const paint = (layer: string, color: number) => ({
      type: "set_pixels" as const,
      target: { layer, frame: "F1" },
      pixels: [
        { x: 0, y: 0, color },
        { x: 1, y: 0, color },
      ],
    });
    applyOps(sprite, [paint("L1", 3), paint("L3", 2)]);
    return sprite;
  }

  test("without groups or blend modes nothing changes", () => {
    const sprite = testSprite(2, 1);
    expect([...flattenFrame(sprite, "F1")]).toEqual([
      ...flattenFrameReference(sprite, "F1"),
    ]);
  });

  test("a multiply layer darkens what is under it", () => {
    const sprite = painted();
    applyOps(sprite, [
      { type: "update_layer", layer: "L3", blendMode: "multiply" },
    ]);
    const [r, g, b, a] = flattenFrame(sprite, "F1");
    // #ffcd75 x #b13e53
    expect([r, g, b, a]).toEqual([
      Math.round((0xff * 0xb1) / 255),
      Math.round((0xcd * 0x3e) / 255),
      Math.round((0x75 * 0x53) / 255),
      255,
    ]);
  });

  test("a hidden group hides its contents; its opacity fades them together", () => {
    const sprite = painted();
    applyOps(sprite, [{ type: "update_layer", layer: "L2", visible: false }]);
    expect([...flattenFrame(sprite, "F1").slice(0, 4)]).toEqual([
      0xff, 0xcd, 0x75, 255,
    ]);
    expect(compositeIndices(sprite, "F1")[0]).toBe(3);
    applyOps(sprite, [
      { type: "update_layer", layer: "L2", visible: true, opacity: 0.5 },
    ]);
    const [r] = flattenFrame(sprite, "F1");
    expect(r).toBe(Math.round((0xff + 0xb1) / 2));
  });

  test("blend formulas", () => {
    expect(blendColor("screen", [0.5, 0, 1], [0.5, 1, 0])).toEqual([
      0.75, 1, 1,
    ]);
    expect(blendColor("difference", [0.2, 0.8, 0.5], [0.5, 0.5, 0.5])).toEqual([
      0.3, 0.30000000000000004, 0,
    ]);
    const lum = ([r, g, b]: number[]) => 0.3 * r + 0.59 * g + 0.11 * b;
    const out = blendColor("color", [0.5, 0.5, 0.5], [1, 0, 0]);
    expect(lum(out)).toBeCloseTo(0.5);
    expect(out[0]).toBeGreaterThan(out[1]);
  });
});

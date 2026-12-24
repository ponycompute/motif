import { describe, expect, test } from "bun:test";
import { forcePatch } from "../history/force-patch";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { deserializeSprite, serializeSprite } from "../serialize/sprite-json";
import { linkedKeys, restoreCels } from "../sprite/cel-links";
import { type CelKey, celKey, type Sprite } from "../sprite/sprite";
import { testSprite } from "../test-support";

const key = (frame: string, layer = "L1"): CelKey => celKey({ layer, frame });

/** Three frames on one layer; F1 has a dot at (0,0). */
function sprite3(): Sprite {
  const sprite = testSprite(2, 2);
  applyOps(sprite, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [{ x: 0, y: 0, color: 1 }],
    },
    { type: "add_frame" },
    { type: "add_frame" },
  ]);
  return sprite;
}

const draw = (sprite: Sprite, frame: string, color: number) =>
  applyOps(sprite, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame },
      pixels: [{ x: 1, y: 1, color }],
    },
  ]);

describe("linked cels", () => {
  test("link_cels shares the first cel's pixels; drawing on one draws on all", () => {
    const sprite = sprite3();
    applyOps(sprite, [
      { type: "link_cels", layer: "L1", frames: ["F1", "F3"] },
    ]);
    expect(sprite.cels.get(key("F3"))).toBe(sprite.cels.get(key("F1")));
    draw(sprite, "F3", 2);
    expect(sprite.cels.get(key("F1"))?.pixels[3]).toBe(2);
    expect(sprite.cels.get(key("F2"))?.pixels[3]).toBe(0);
    expect(linkedKeys(sprite.cels, key("F1"))).toEqual([key("F3")]);
  });

  test("undoing a link brings back the cel's own pixels, and redo links again", () => {
    const sprite = sprite3();
    draw(sprite, "F3", 3);
    const patches = applyOps(sprite, [
      { type: "link_cels", layer: "L1", frames: ["F1", "F3"] },
    ]);
    revertPatches(sprite, patches);
    expect(sprite.cels.get(key("F3"))).not.toBe(sprite.cels.get(key("F1")));
    expect(sprite.cels.get(key("F3"))?.pixels[3]).toBe(3);
    for (const patch of patches) {
      forcePatch(sprite, patch, "after");
    }
    expect(sprite.cels.get(key("F3"))).toBe(sprite.cels.get(key("F1")));
  });

  test("unlink_cel gives a cel its own copy", () => {
    const sprite = sprite3();
    applyOps(sprite, [
      { type: "link_cels", layer: "L1", frames: ["F1", "F2"] },
      { type: "unlink_cel", layer: "L1", frame: "F2" },
    ]);
    draw(sprite, "F2", 2);
    expect(sprite.cels.get(key("F1"))?.pixels[3]).toBe(0);
    expect(sprite.cels.get(key("F2"))?.pixels[0]).toBe(1);
    expect(
      applyOps(sprite, [{ type: "unlink_cel", layer: "L1", frame: "F2" }]),
    ).toEqual([]);
  });

  test("a linked duplicate frame shares every layer's cel", () => {
    const sprite = sprite3();
    applyOps(sprite, [
      { type: "add_frame", copyOf: "F1", linked: true, index: 1 },
    ]);
    expect(sprite.cels.get(key("F4"))).toBe(sprite.cels.get(key("F1")));
  });

  test("removing the frame a link started from keeps the others linked, and undo restores it", () => {
    const sprite = sprite3();
    applyOps(sprite, [
      { type: "link_cels", layer: "L1", frames: ["F1", "F2", "F3"] },
    ]);
    const patches = applyOps(sprite, [{ type: "remove_frame", frame: "F1" }]);
    expect(sprite.cels.get(key("F2"))).toBe(sprite.cels.get(key("F3")));
    revertPatches(sprite, patches);
    expect(sprite.cels.get(key("F1"))).toBe(sprite.cels.get(key("F2")));
  });

  test("links survive saving and resizing", () => {
    const sprite = sprite3();
    applyOps(sprite, [
      { type: "link_cels", layer: "L1", frames: ["F2", "F3"] },
    ]);
    const json = serializeSprite(sprite);
    expect(json.links).toEqual({ [key("F3")]: key("F2") });
    const loaded = deserializeSprite(json);
    expect(loaded.cels.get(key("F3"))).toBe(loaded.cels.get(key("F2")));
    applyOps(loaded, [{ type: "resize_canvas", width: 4, height: 4 }]);
    expect(loaded.cels.get(key("F3"))).toBe(loaded.cels.get(key("F2")));
    expect(loaded.cels.get(key("F3"))?.pixels).toHaveLength(16);
  });

  test("link_cels refuses one frame, repeats, and missing frames", () => {
    const sprite = sprite3();
    expect(() =>
      applyOps(sprite, [{ type: "link_cels", layer: "L1", frames: ["F1"] }]),
    ).toThrow();
    expect(() =>
      applyOps(sprite, [
        { type: "link_cels", layer: "L1", frames: ["F1", "F1"] },
      ]),
    ).toThrow();
    expect(() =>
      applyOps(sprite, [
        { type: "link_cels", layer: "L1", frames: ["F1", "F9"] },
      ]),
    ).toThrow();
  });
});

describe("restoreCels", () => {
  test("relinks to a partner that still has the same pixels, and copies otherwise", () => {
    const cels = new Map<CelKey, { pixels: Uint8Array }>();
    const shared = Uint8Array.from([1, 0]);
    restoreCels(cels, [
      { key: key("F2"), pixels: shared, linkedTo: key("F1") },
      { key: key("F1"), pixels: shared },
      { key: key("F3"), pixels: Uint8Array.from([2, 2]), linkedTo: key("F1") },
    ]);
    expect(cels.get(key("F2"))).toBe(cels.get(key("F1")));
    expect(cels.get(key("F3"))).not.toBe(cels.get(key("F1")));
    expect([...(cels.get(key("F3"))?.pixels ?? [])]).toEqual([2, 2]);
  });
});

test("drawing on a linked partner does not change what undoing a removed frame brings back", () => {
  const sprite = testSprite(2, 1);
  applyOps(sprite, [{ type: "add_frame", copyOf: "F1", linked: true }]);
  const removed = applyOps(sprite, [{ type: "remove_frame", frame: "F1" }]);
  const drawn = applyOps(sprite, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F2" },
      pixels: [{ x: 0, y: 0, color: 2 }],
    },
  ]);
  revertPatches(sprite, drawn);
  revertPatches(sprite, removed);
  expect([...(sprite.cels.get(key("F1"))?.pixels ?? [])]).toEqual([0, 0]);
  expect(linkedKeys(sprite.cels, key("F1"))).toEqual([key("F2")]);
});

test("undoing an unlink refuses to throw away what was drawn since", () => {
  const sprite = testSprite(2, 1);
  applyOps(sprite, [{ type: "add_frame", copyOf: "F1", linked: true }]);
  const unlinked = applyOps(sprite, [
    { type: "unlink_cel", layer: "L1", frame: "F2" },
  ]);
  applyOps(sprite, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F2" },
      pixels: [{ x: 0, y: 0, color: 2 }],
    },
  ]);
  expect(() => revertPatches(sprite, unlinked)).toThrow(/would lose them/);
  expect(sprite.cels.get(key("F2"))?.pixels[0]).toBe(2);
});

import { describe, expect, test } from "bun:test";
import { MotifError } from "../errors";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { deserializeSprite, serializeSprite } from "../serialize/sprite-json";
import { createSprite, type Sprite } from "../sprite/sprite";
import { rows, TARGET, testSprite } from "../test-support";
import { decodeRows } from "../text-grid/decode";
import { encodeRows } from "../text-grid/encode";
import type { Op } from "./op";

function painted(lines: string[]): Sprite {
  const sprite = testSprite(lines[0].length, lines.length);
  applyOps(sprite, [
    {
      type: "paint_grid",
      target: TARGET,
      at: { x: 0, y: 0 },
      grid: decodeRows(lines, "compact"),
    },
  ]);
  return sprite;
}
function celRows(sprite: Sprite, key: `${string}:${string}`): string[] {
  const cel = sprite.cels.get(key);
  if (!cel) {
    throw new Error(`no cel ${key}`);
  }
  return encodeRows(
    { width: sprite.width, height: sprite.height, pixels: cel.pixels },
    "compact",
  );
}
function codeOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof MotifError ? error.code : String(error);
  }
  return "no error";
}
const snapshot = (sprite: Sprite): string =>
  JSON.stringify(serializeSprite(sprite));

describe("transforms", () => {
  test("shift moves a region, clears where it was, and does not erase with transparency", () => {
    const sprite = painted(["12..", ".3..", "...2"]);
    applyOps(sprite, [
      {
        type: "shift",
        target: TARGET,
        rect: { x: 0, y: 0, width: 2, height: 2 },
        dx: 2,
        dy: 1,
      },
    ]);
    expect(rows(sprite)).toEqual(["....", "..12", "...3"]);
  });

  test("shift of the whole canvas clips what leaves it", () => {
    const sprite = painted(["12", "3."]);
    applyOps(sprite, [{ type: "shift", target: TARGET, dx: 1, dy: 0 }]);
    expect(rows(sprite)).toEqual([".1", ".3"]);
  });

  test("flip mirrors within the region only", () => {
    const sprite = painted(["123.", "2..1"]);
    applyOps(sprite, [
      {
        type: "flip",
        target: TARGET,
        rect: { x: 0, y: 0, width: 3, height: 2 },
        axis: "horizontal",
      },
    ]);
    expect(rows(sprite)).toEqual(["321.", "..21"]);
    applyOps(sprite, [{ type: "flip", target: TARGET, axis: "vertical" }]);
    expect(rows(sprite)).toEqual(["..21", "321."]);
  });

  test("replace_color swaps one index for another, optionally in a region", () => {
    const sprite = painted(["1212"]);
    applyOps(sprite, [
      {
        type: "replace_color",
        target: TARGET,
        rect: { x: 0, y: 0, width: 2, height: 1 },
        from: 1,
        to: 3,
      },
    ]);
    expect(rows(sprite)).toEqual(["3212"]);
    applyOps(sprite, [
      { type: "replace_color", target: TARGET, from: 2, to: 0 },
    ]);
    expect(rows(sprite)).toEqual(["3.1."]);
  });

  test("every transform reverts byte for byte", () => {
    const ops: Op[] = [
      {
        type: "shift",
        target: TARGET,
        rect: { x: 1, y: 0, width: 2, height: 2 },
        dx: -1,
        dy: 1,
      },
      { type: "flip", target: TARGET, axis: "horizontal" },
      { type: "replace_color", target: TARGET, from: 2, to: 1 },
    ];
    for (const op of ops) {
      const sprite = painted(["123.", "2.31", "..2."]);
      const before = rows(sprite);
      revertPatches(sprite, applyOps(sprite, [op]));
      expect(rows(sprite)).toEqual(before);
    }
  });

  test("a region off the canvas is an error", () => {
    const sprite = testSprite(2, 2);
    expect(
      codeOf(() =>
        applyOps(sprite, [
          {
            type: "flip",
            target: TARGET,
            rect: { x: 5, y: 5, width: 1, height: 1 },
            axis: "horizontal",
          },
        ]),
      ),
    ).toBe("invalid_argument");
  });
});

describe("palette ops", () => {
  test("colours can be changed and appended, and both revert", () => {
    const sprite = testSprite(1, 1);
    const patches = applyOps(sprite, [
      { type: "set_palette_color", index: 2, color: "#ABCDEF" },
      { type: "add_palette_colors", colors: ["#010203"] },
    ]);
    expect(sprite.palette.colors).toEqual([
      "#00000000",
      "#1a1c2c",
      "#abcdef",
      "#ffcd75",
      "#010203",
    ]);
    revertPatches(sprite, patches);
    expect(sprite.palette.colors).toEqual([
      "#00000000",
      "#1a1c2c",
      "#b13e53",
      "#ffcd75",
    ]);
  });

  test("index 0, unknown indices and bad colours are rejected", () => {
    const sprite = testSprite(1, 1);
    expect(
      codeOf(() =>
        applyOps(sprite, [
          { type: "set_palette_color", index: 0, color: "#ffffff" },
        ]),
      ),
    ).toBe("invalid_color");
    expect(
      codeOf(() =>
        applyOps(sprite, [
          { type: "set_palette_color", index: 9, color: "#ffffff" },
        ]),
      ),
    ).toBe("invalid_color");
    expect(
      codeOf(() =>
        applyOps(sprite, [{ type: "add_palette_colors", colors: ["red"] }]),
      ),
    ).toBe("invalid_color");
  });

  test("a colour that pixels now use cannot be un-added", () => {
    const sprite = testSprite(1, 1);
    const added = applyOps(sprite, [
      { type: "add_palette_colors", colors: ["#010203"] },
    ]);
    applyOps(sprite, [
      {
        type: "set_pixels",
        target: TARGET,
        pixels: [{ x: 0, y: 0, color: 4 }],
      },
    ]);
    const before = snapshot(sprite);
    expect(codeOf(() => revertPatches(sprite, added))).toBe("revert_conflict");
    expect(snapshot(sprite)).toBe(before);
  });
});

describe("structure ops", () => {
  test("layers can be added, restacked, hidden and removed", () => {
    const sprite = testSprite(2, 1);
    applyOps(sprite, [
      { type: "add_layer", name: "Outline" },
      { type: "add_layer", name: "Shadow", index: 0 },
      { type: "update_layer", layer: "L2", visible: false, opacity: 0.5 },
    ]);
    expect(
      sprite.layers.map((layer) => [layer.id, layer.name, layer.visible]),
    ).toEqual([
      ["L3", "Shadow", true],
      ["L1", "Layer 1", true],
      ["L2", "Outline", false],
    ]);
    expect([...sprite.cels.keys()].sort()).toEqual(["L1:F1", "L2:F1", "L3:F1"]);
    applyOps(sprite, [
      { type: "move_layer", layer: "L3", index: 2 },
      { type: "remove_layer", layer: "L2" },
    ]);
    expect(sprite.layers.map((layer) => layer.id)).toEqual(["L1", "L3"]);
    expect(sprite.cels.has("L2:F1")).toBe(false);
  });

  test("a frame can be added blank or as a copy, and ids are never reused", () => {
    const sprite = painted(["12"]);
    applyOps(sprite, [
      { type: "update_frame", frame: "F1", durationMs: 250 },
      { type: "add_frame", copyOf: "F1" },
      { type: "add_frame", index: 0 },
      { type: "remove_frame", frame: "F2" },
      { type: "add_frame" },
    ]);
    expect(sprite.frames).toEqual([
      { id: "F3", durationMs: 100 },
      { id: "F1", durationMs: 250 },
      { id: "F4", durationMs: 100 },
    ]);
    expect(celRows(sprite, "L1:F3")).toEqual([".."]);
    expect(sprite.cels.has("L1:F2")).toBe(false);
  });

  test("a copied frame is independent of its source", () => {
    const sprite = painted(["12"]);
    applyOps(sprite, [
      { type: "add_frame", copyOf: "F1" },
      {
        type: "set_pixels",
        target: { layer: "L1", frame: "F2" },
        pixels: [{ x: 0, y: 0, color: 3 }],
      },
    ]);
    expect(celRows(sprite, "L1:F1")).toEqual(["12"]);
    expect(celRows(sprite, "L1:F2")).toEqual(["32"]);
  });

  test("tags follow frame removal", () => {
    const sprite = testSprite(1, 1);
    applyOps(sprite, [
      { type: "add_frame" },
      { type: "add_frame" },
      { type: "set_tag", name: "walk", fromFrame: "F1", toFrame: "F3" },
      { type: "set_tag", name: "blink", fromFrame: "F2", toFrame: "F2" },
      { type: "remove_frame", frame: "F3" },
      { type: "remove_frame", frame: "F2" },
    ]);
    expect(sprite.tags).toEqual([
      { name: "walk", fromFrame: "F1", toFrame: "F1" },
    ]);
    expect(
      codeOf(() =>
        applyOps(sprite, [
          { type: "set_tag", name: "x", fromFrame: "F1", toFrame: "F9" },
        ]),
      ),
    ).toBe("frame_not_found");
  });

  test("the last layer and the last frame cannot be removed", () => {
    const sprite = testSprite(1, 1);
    expect(
      codeOf(() => applyOps(sprite, [{ type: "remove_layer", layer: "L1" }])),
    ).toBe("invalid_argument");
    expect(
      codeOf(() => applyOps(sprite, [{ type: "remove_frame", frame: "F1" }])),
    ).toBe("invalid_argument");
  });

  test("a transaction that builds and draws a frame reverts and re-applies exactly", () => {
    const sprite = painted(["12"]);
    const before = snapshot(sprite);
    const patches = applyOps(sprite, [
      { type: "add_layer" },
      { type: "add_frame", copyOf: "F1" },
      {
        type: "set_pixels",
        target: { layer: "L2", frame: "F2" },
        pixels: [{ x: 1, y: 0, color: 3 }],
      },
      { type: "set_tag", name: "idle", fromFrame: "F1", toFrame: "F2" },
    ]);
    const after = snapshot(sprite);
    const undo = revertPatches(sprite, patches);
    expect(snapshot(sprite)).toBe(before);
    revertPatches(sprite, undo.patches);
    expect(snapshot(sprite)).toBe(after);
  });

  test("removing a layer can be reverted with its drawing intact", () => {
    const sprite = painted(["12"]);
    applyOps(sprite, [{ type: "add_layer" }]);
    const removed = applyOps(sprite, [{ type: "remove_layer", layer: "L1" }]);
    revertPatches(sprite, removed);
    expect(sprite.layers.map((layer) => layer.id)).toEqual(["L1", "L2"]);
    expect(celRows(sprite, "L1:F1")).toEqual(["12"]);
  });

  test("redoing a reverted frame brings back what was drawn on it meanwhile", () => {
    const sprite = testSprite(2, 1);
    const added = applyOps(sprite, [{ type: "add_frame" }]);
    applyOps(sprite, [
      {
        type: "set_pixels",
        target: { layer: "L1", frame: "F2" },
        pixels: [{ x: 0, y: 0, color: 1 }],
      },
    ]);
    const undo = revertPatches(sprite, added);
    expect(sprite.frames.map((frame) => frame.id)).toEqual(["F1"]);
    revertPatches(sprite, undo.patches);
    expect(celRows(sprite, "L1:F2")).toEqual(["1."]);
  });

  test("a structure edit that has been built on cannot be reverted alone, and nothing changes", () => {
    const sprite = testSprite(1, 1);
    const first = applyOps(sprite, [{ type: "add_frame" }]);
    applyOps(sprite, [{ type: "add_frame" }]);
    const before = snapshot(sprite);
    expect(codeOf(() => revertPatches(sprite, first))).toBe("revert_conflict");
    expect(snapshot(sprite)).toBe(before);
  });

  test("a failing op rolls back structure changes made earlier in the same transaction", () => {
    const sprite = testSprite(1, 1);
    const before = snapshot(sprite);
    expect(
      codeOf(() =>
        applyOps(sprite, [
          { type: "add_layer" },
          { type: "add_frame" },
          { type: "remove_frame", frame: "F9" },
        ]),
      ),
    ).toBe("frame_not_found");
    expect(snapshot(sprite)).toBe(before);
  });

  test("structure survives serialisation", () => {
    const sprite = createSprite({
      id: "s",
      name: "s",
      width: 1,
      height: 1,
      palette: ["#000000"],
    });
    applyOps(sprite, [
      { type: "add_layer" },
      { type: "add_frame" },
      { type: "set_tag", name: "a", fromFrame: "F1", toFrame: "F2" },
    ]);
    expect(snapshot(deserializeSprite(serializeSprite(sprite)))).toBe(
      snapshot(sprite),
    );
  });
});

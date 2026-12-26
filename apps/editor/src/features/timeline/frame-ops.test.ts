import { describe, expect, test } from "bun:test";
import { applyOps, celKey, createSprite, type Sprite } from "@motif/core";
import {
  copyCels,
  inRange,
  pasteCelOps,
  rangeSize,
  reorderFrameOps,
} from "./frame-ops";
import { playbackSequence } from "./use-playback";

function apply(order: string[], ops: ReturnType<typeof reorderFrameOps>) {
  const result = [...order];
  for (const op of ops) {
    result.splice(result.indexOf(op.frame), 1);
    result.splice(op.index, 0, op.frame);
  }
  return result;
}

describe("reorderFrameOps", () => {
  const order = ["A", "B", "C", "D", "E"];

  test("moves one frame later or earlier", () => {
    expect(apply(order, reorderFrameOps(order, ["A"], 3))).toEqual([
      "B",
      "C",
      "A",
      "D",
      "E",
    ]);
    expect(apply(order, reorderFrameOps(order, ["E"], 0))).toEqual([
      "E",
      "A",
      "B",
      "C",
      "D",
    ]);
  });

  test("moves a block together, keeping its order", () => {
    expect(apply(order, reorderFrameOps(order, ["B", "C"], 5))).toEqual([
      "A",
      "D",
      "E",
      "B",
      "C",
    ]);
  });

  test("dropping a frame where it is makes no ops", () => {
    expect(reorderFrameOps(order, ["B"], 1)).toEqual([]);
    expect(reorderFrameOps(order, ["B"], 2)).toEqual([]);
  });
});

/** Two layers, two frames, each cel filled with its own colour at (0,0). */
function grid(): Sprite {
  const sprite = createSprite({
    id: "t",
    name: "t",
    width: 2,
    height: 1,
    palette: ["#111111", "#222222", "#333333", "#444444"],
  });
  applyOps(sprite, [{ type: "add_layer" }, { type: "add_frame" }]);
  let color = 1;
  for (const layer of ["L1", "L2"]) {
    for (const frame of ["F1", "F2"]) {
      applyOps(sprite, [
        {
          type: "set_pixels",
          target: { layer, frame },
          pixels: [{ x: 0, y: 0, color: color++ }],
        },
      ]);
    }
  }
  return sprite;
}

const firstPixel = (sprite: Sprite, layer: string, frame: string) =>
  sprite.cels.get(celKey({ layer, frame }))?.pixels[0];

describe("cel ranges", () => {
  test("ranges work whichever corner they start from", () => {
    const range = {
      layers: [1, 0] as [number, number],
      frames: [2, 1] as [number, number],
    };
    expect(rangeSize(range)).toBe(4);
    expect(inRange(range, 0, 1)).toBe(true);
    expect(inRange(range, 0, 0)).toBe(false);
  });

  test("copying a block and pasting it past the last frame adds frames", () => {
    const sprite = grid();
    const block = copyCels(sprite, { layers: [0, 1], frames: [0, 1] });
    expect(block.rows.map((row) => row.map((cel) => cel[0]))).toEqual([
      [3, 4],
      [1, 2],
    ]);
    applyOps(sprite, pasteCelOps(sprite, block, { layer: 1, frame: 1 }));
    expect(sprite.frames.map((frame) => frame.id)).toEqual(["F1", "F2", "F3"]);
    expect(firstPixel(sprite, "L2", "F2")).toBe(3);
    expect(firstPixel(sprite, "L2", "F3")).toBe(4);
    expect(firstPixel(sprite, "L1", "F2")).toBe(1);
    expect(firstPixel(sprite, "L1", "F3")).toBe(2);
  });

  test("rows past the bottom layer are dropped", () => {
    const sprite = grid();
    const block = copyCels(sprite, { layers: [0, 1], frames: [0, 0] });
    const ops = pasteCelOps(sprite, block, { layer: 0, frame: 1 });
    applyOps(sprite, ops);
    expect(firstPixel(sprite, "L1", "F2")).toBe(3);
    expect(firstPixel(sprite, "L2", "F2")).toBe(4);
  });
});

describe("pasting cels", () => {
  test("cels linked to each other each get their own picture", () => {
    const sprite = grid();
    const block = copyCels(sprite, { layers: [1, 1], frames: [0, 1] });
    applyOps(sprite, [
      { type: "link_cels", layer: "L1", frames: ["F1", "F2"] },
    ]);
    applyOps(sprite, pasteCelOps(sprite, block, { layer: 0, frame: 0 }));
    expect(firstPixel(sprite, "L1", "F1")).toBe(3);
    expect(firstPixel(sprite, "L1", "F2")).toBe(4);
  });

  test("cels pasted in another document keep their colours", () => {
    const block = copyCels(grid(), { layers: [0, 0], frames: [0, 0] });
    const other = createSprite({
      id: "other",
      name: "other",
      width: 2,
      height: 1,
      palette: ["#444444", "#111111"],
    });
    applyOps(other, pasteCelOps(other, block, { layer: 0, frame: 0 }));
    expect(firstPixel(other, "L1", "F1")).toBe(2);
  });

  test("tilemap cels place the same tiles and leave the shared tiles alone", () => {
    const sprite = createSprite({
      id: "t",
      name: "t",
      width: 4,
      height: 2,
      palette: ["#111111", "#222222"],
    });
    applyOps(sprite, [
      { type: "add_tileset", tileWidth: 2, tileHeight: 2 },
      { type: "add_layer", tileset: "T1" },
      { type: "set_tile", tileset: "T1", pixels: [1, 1, 1, 1] },
      { type: "set_tile", tileset: "T1", pixels: [2, 1, 2, 1] },
      {
        type: "set_tiles",
        target: { layer: "L2", frame: "F1" },
        cells: [
          { column: 0, row: 0, tile: 1 },
          { column: 1, row: 0, tile: 1 },
        ],
      },
      { type: "add_frame" },
      {
        type: "set_tiles",
        target: { layer: "L2", frame: "F2" },
        cells: [{ column: 1, row: 0, tile: 2, flipX: true }],
      },
    ]);
    const tiles = structuredClone(sprite.tilesets[0].tiles);
    const block = copyCels(sprite, { layers: [1, 1], frames: [1, 1] });
    applyOps(sprite, pasteCelOps(sprite, block, { layer: 1, frame: 0 }));
    expect(sprite.tilesets[0].tiles).toEqual(tiles);
    expect(sprite.tilemaps["L2:F1"]).toEqual(sprite.tilemaps["L2:F2"]);
  });
});

describe("playbackSequence", () => {
  test("plays the whole timeline, or only a tag in its direction", () => {
    const sprite = grid();
    applyOps(sprite, [
      { type: "add_frame" },
      {
        type: "set_tag",
        name: "hop",
        fromFrame: "F1",
        toFrame: "F3",
        direction: "pingpong",
      },
    ]);
    expect(playbackSequence(sprite, null)).toEqual([0, 1, 2]);
    expect(playbackSequence(sprite, "hop")).toEqual([0, 1, 2, 1]);
    expect(playbackSequence(sprite, "missing")).toEqual([0, 1, 2]);
  });
});

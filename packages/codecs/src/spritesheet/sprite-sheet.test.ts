import { expect, test } from "bun:test";
import { applyOps, createSprite } from "@motif/core";
import { buildSpriteSheet, scaleNearest } from "./sprite-sheet";

function animated() {
  const sprite = createSprite({
    id: "s",
    name: "hero",
    width: 1,
    height: 1,
    palette: ["#ff0000", "#00ff00", "#0000ff"],
  });
  applyOps(sprite, [
    { type: "add_frame", durationMs: 80 },
    { type: "add_frame", durationMs: 120 },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [{ x: 0, y: 0, color: 1 }],
    },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F2" },
      pixels: [{ x: 0, y: 0, color: 2 }],
    },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F3" },
      pixels: [{ x: 0, y: 0, color: 3 }],
    },
    { type: "set_tag", name: "run", fromFrame: "F2", toFrame: "F3" },
  ]);
  return sprite;
}

test("frames are laid out in order with rectangles, durations and tags", () => {
  const sheet = buildSpriteSheet(animated(), {
    imageName: "hero.png",
    scale: 2,
    columns: 2,
  });
  expect([sheet.width, sheet.height]).toEqual([4, 4]);
  const at = (x: number, y: number) => [
    ...sheet.rgba.subarray((y * 4 + x) * 4, (y * 4 + x) * 4 + 4),
  ];
  expect(at(1, 1)).toEqual([255, 0, 0, 255]);
  expect(at(2, 0)).toEqual([0, 255, 0, 255]);
  expect(at(0, 3)).toEqual([0, 0, 255, 255]);
  expect(at(3, 3)).toEqual([0, 0, 0, 0]);
  expect(
    sheet.metadata.frames.map((frame) => [frame.frame, frame.duration]),
  ).toEqual([
    [{ x: 0, y: 0, w: 2, h: 2 }, 100],
    [{ x: 2, y: 0, w: 2, h: 2 }, 80],
    [{ x: 0, y: 2, w: 2, h: 2 }, 120],
  ]);
  expect(sheet.metadata.meta.frameTags).toEqual([
    { name: "run", from: 1, to: 2, direction: "forward" },
  ]);
  expect(sheet.metadata.meta.size).toEqual({ w: 4, h: 4 });
});

test("a tag exports only its frames, renumbered from zero", () => {
  const sheet = buildSpriteSheet(animated(), {
    imageName: "run.png",
    tag: "run",
  });
  expect([sheet.width, sheet.height]).toEqual([2, 1]);
  expect([...sheet.rgba]).toEqual([0, 255, 0, 255, 0, 0, 255, 255]);
  expect(sheet.metadata.meta.frameTags).toEqual([
    { name: "run", from: 0, to: 1, direction: "forward" },
  ]);
  expect(() =>
    buildSpriteSheet(animated(), { imageName: "x.png", tag: "jump" }),
  ).toThrow(/No tag "jump". Tags: run/);
});

test("frames are named by number, as Phaser's createFromAseprite looks them up", () => {
  const names = (options: { tag?: string; mergeDuplicates?: boolean }) =>
    buildSpriteSheet(animated(), {
      imageName: "hero.png",
      ...options,
    }).metadata.frames.map((frame) => frame.filename);
  expect(names({})).toEqual(["0", "1", "2"]);
  expect(names({ mergeDuplicates: true })).toEqual(["0", "1", "2"]);
  // Counted within the sheet, like the tags' from and to.
  expect(names({ tag: "run" })).toEqual(["0", "1"]);
});

test("scaleNearest repeats each pixel", () => {
  const scaled = scaleNearest(
    Uint8ClampedArray.from([1, 2, 3, 4, 5, 6, 7, 8]),
    2,
    1,
    2,
  );
  expect([...scaled]).toEqual([
    1, 2, 3, 4, 1, 2, 3, 4, 5, 6, 7, 8, 5, 6, 7, 8, 1, 2, 3, 4, 1, 2, 3, 4, 5,
    6, 7, 8, 5, 6, 7, 8,
  ]);
});

/** 4x4 frames: a 1x2 bar that moves, and a repeat of the first frame. */
function bars() {
  const sprite = createSprite({
    id: "s",
    name: "bar",
    width: 4,
    height: 4,
    palette: ["#ff0000", "#0000ff"],
  });
  applyOps(sprite, [
    { type: "add_frame" },
    { type: "add_frame" },
    { type: "add_layer", name: "top" },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [
        { x: 1, y: 1, color: 1 },
        { x: 1, y: 2, color: 1 },
      ],
    },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F2" },
      pixels: [
        { x: 3, y: 2, color: 1 },
        { x: 3, y: 3, color: 1 },
      ],
    },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F3" },
      pixels: [
        { x: 1, y: 1, color: 1 },
        { x: 1, y: 2, color: 1 },
      ],
    },
    {
      type: "set_pixels",
      target: { layer: "L2", frame: "F1" },
      pixels: [{ x: 0, y: 0, color: 2 }],
    },
  ]);
  return sprite;
}

test("trim cuts each frame to its pixels and records where it sat", () => {
  const sprite = bars();
  applyOps(sprite, [{ type: "remove_layer", layer: "L2" }]);
  const sheet = buildSpriteSheet(sprite, { imageName: "bar.png", trim: true });
  expect([sheet.width, sheet.height]).toEqual([3, 2]);
  expect(sheet.metadata.frames.map((frame) => frame.spriteSourceSize)).toEqual([
    { x: 1, y: 1, w: 1, h: 2 },
    { x: 3, y: 2, w: 1, h: 2 },
    { x: 1, y: 1, w: 1, h: 2 },
  ]);
  expect(sheet.metadata.frames[1].frame).toEqual({ x: 1, y: 0, w: 1, h: 2 });
  expect(sheet.metadata.frames.every((frame) => frame.trimmed)).toBe(true);
  expect(sheet.metadata.frames[0].sourceSize).toEqual({ w: 4, h: 4 });
});

test("padding goes between cells and around the edge", () => {
  const sheet = buildSpriteSheet(bars(), {
    imageName: "bar.png",
    padding: 2,
    columns: 2,
  });
  expect([sheet.width, sheet.height]).toEqual([2 + 2 * 6, 2 + 2 * 6]);
  expect(sheet.metadata.frames.map((frame) => frame.frame)).toEqual([
    { x: 2, y: 2, w: 4, h: 4 },
    { x: 8, y: 2, w: 4, h: 4 },
    { x: 2, y: 8, w: 4, h: 4 },
  ]);
});

test("merged duplicates share a rectangle", () => {
  const sprite = bars();
  applyOps(sprite, [{ type: "remove_layer", layer: "L2" }]);
  const sheet = buildSpriteSheet(sprite, {
    imageName: "bar.png",
    mergeDuplicates: true,
  });
  expect([sheet.width, sheet.height]).toEqual([8, 4]);
  expect(sheet.metadata.frames[2].frame).toEqual(
    sheet.metadata.frames[0].frame,
  );
  expect(sheet.metadata.frames).toHaveLength(3);
});

test("packed sheets hold every cell without overlap", () => {
  const sheet = buildSpriteSheet(bars(), {
    imageName: "bar.png",
    layout: "packed",
    trim: true,
    padding: 1,
  });
  const rects = sheet.metadata.frames.map((frame) => frame.frame);
  for (const [index, a] of rects.entries()) {
    expect(a.x + a.w).toBeLessThanOrEqual(sheet.width - 1);
    expect(a.y + a.h).toBeLessThanOrEqual(sheet.height - 1);
    for (const b of rects.slice(index + 1)) {
      const apart =
        a.x + a.w <= b.x ||
        b.x + b.w <= a.x ||
        a.y + a.h <= b.y ||
        b.y + b.h <= a.y;
      expect(apart).toBe(true);
    }
  }
});

test("split layers gives each visible layer its own cell per frame", () => {
  const sheet = buildSpriteSheet(bars(), {
    imageName: "bar.png",
    splitLayers: true,
  });
  expect(sheet.metadata.frames.map((frame) => frame.filename)).toEqual([
    "bar (Layer 1) 0",
    "bar (top) 0",
    "bar (Layer 1) 1",
    "bar (top) 1",
    "bar (Layer 1) 2",
    "bar (top) 2",
  ]);
  expect(sheet.metadata.meta.layers?.map((layer) => layer.name)).toEqual([
    "Layer 1",
    "top",
  ]);
  // The top layer's cell has only its own blue pixel.
  const { x } = sheet.metadata.frames[1].frame;
  const at = (px: number, py: number) => [
    ...sheet.rgba.subarray(
      (py * sheet.width + px) * 4,
      (py * sheet.width + px) * 4 + 4,
    ),
  ];
  expect(at(x, 0)).toEqual([0, 0, 255, 255]);
  expect(at(x + 1, 1)).toEqual([0, 0, 0, 0]);
});

test("slices go into the sheet data in Aseprite's layout, scaled", () => {
  const sprite = animated();
  applyOps(sprite, [
    {
      type: "set_slice",
      name: "dot",
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      pivot: { x: 0, y: 1 },
    },
  ]);
  const sheet = buildSpriteSheet(sprite, { imageName: "x.png", scale: 3 });
  expect(sheet.metadata.meta.slices).toEqual([
    {
      name: "dot",
      color: "#0000ffff",
      keys: [
        { frame: 0, bounds: { x: 0, y: 0, w: 3, h: 3 }, pivot: { x: 0, y: 3 } },
      ],
    },
  ]);
});

test("split layers leaves reference layers out", () => {
  const sprite = bars();
  sprite.layers[1].reference = true;
  const sheet = buildSpriteSheet(sprite, {
    imageName: "bar.png",
    splitLayers: true,
  });
  expect(sheet.metadata.frames.map((frame) => frame.filename)).toEqual([
    "bar (Layer 1) 0",
    "bar (Layer 1) 1",
    "bar (Layer 1) 2",
  ]);
});

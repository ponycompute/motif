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

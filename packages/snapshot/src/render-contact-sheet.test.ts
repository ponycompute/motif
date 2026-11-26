import { expect, test } from "bun:test";
import { applyOps, createSprite } from "@motif/core";
import { renderContactSheet } from "./render-contact-sheet";
import { renderSnapshot } from "./render-snapshot";

function blinkSprite() {
  const sprite = createSprite({
    id: "s",
    name: "blink",
    width: 4,
    height: 4,
    palette: ["#ff0000"],
  });
  applyOps(sprite, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [{ x: 1, y: 1, color: 1 }],
    },
    { type: "add_frame" },
    { type: "add_frame", copyOf: "F1" },
  ]);
  return sprite;
}

function hasColor(
  rgba: Uint8ClampedArray,
  [r, g, b]: [number, number, number],
): boolean {
  for (let offset = 0; offset < rgba.length; offset += 4) {
    if (
      rgba[offset] === r &&
      rgba[offset + 1] === g &&
      rgba[offset + 2] === b
    ) {
      return true;
    }
  }
  return false;
}

test("lays frames out in a grid with a label strip above each", () => {
  const sprite = blinkSprite();
  const sheet = renderContactSheet(sprite, {
    frames: ["F1", "F2", "F3"],
    scale: 10,
    columns: 3,
  });
  expect(sheet.columns).toBe(3);
  expect(sheet.width).toBe(8 + 3 * (40 + 8));
  expect(sheet.height).toBe(8 + 16 + 40 + 8);
  expect(sheet.rgba.length).toBe(sheet.width * sheet.height * 4);
  expect(hasColor(sheet.rgba, [235, 235, 240])).toBe(true);
  expect(hasColor(sheet.rgba, [0, 230, 255])).toBe(false);
});

test("showChanges outlines what differs from the previous frame", () => {
  const sprite = blinkSprite();
  const sheet = renderContactSheet(sprite, {
    frames: ["F1", "F2", "F3"],
    scale: 10,
    showChanges: true,
  });
  expect(hasColor(sheet.rgba, [0, 230, 255])).toBe(true);
});

test("a change mask outlines only the changed pixel", () => {
  const sprite = blinkSprite();
  const changed = new Uint8Array(16);
  changed[5] = 1;
  const shot = renderSnapshot(sprite, {
    frame: "F1",
    scale: 8,
    grid: false,
    changed,
  });
  const at = (x: number, y: number) => [
    ...shot.rgba.subarray(
      (y * shot.width + x) * 4,
      (y * shot.width + x) * 4 + 3,
    ),
  ];
  expect(at(8, 8)).toEqual([0, 230, 255]);
  expect(at(12, 12)).toEqual([255, 0, 0]);
  expect(at(0, 0)).not.toEqual([0, 230, 255]);
});

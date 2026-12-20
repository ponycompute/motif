import { expect, test } from "bun:test";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { deserializeSprite, serializeSprite } from "../serialize/sprite-json";
import { testSprite } from "../test-support";

test("slices are created, changed, renamed and removed, each undoable", () => {
  const sprite = testSprite(16, 16);
  const created = applyOps(sprite, [
    {
      type: "set_slice",
      name: "panel",
      x: 1,
      y: 2,
      width: 10,
      height: 8,
      center: { x: 3, y: 3, width: 4, height: 2 },
      pivot: { x: 5, y: 8 },
      color: "#FF0000",
    },
  ]);
  expect(sprite.slices).toEqual([
    {
      name: "panel",
      x: 1,
      y: 2,
      width: 10,
      height: 8,
      center: { x: 3, y: 3, width: 4, height: 2 },
      pivot: { x: 5, y: 8 },
      color: "#ff0000",
    },
  ]);
  applyOps(sprite, [
    { type: "set_slice", name: "panel", rename: "box", x: 0, center: null },
  ]);
  expect(sprite.slices[0]).toMatchObject({ name: "box", x: 0, y: 2 });
  expect(sprite.slices[0].center).toBeUndefined();
  expect(sprite.slices[0].pivot).toEqual({ x: 5, y: 8 });
  const removed = applyOps(sprite, [{ type: "remove_slice", name: "box" }]);
  expect(sprite.slices).toEqual([]);
  revertPatches(sprite, removed);
  expect(sprite.slices[0].name).toBe("box");
  expect(created.length).toBeGreaterThan(0);
});

test("bad slices are refused", () => {
  const sprite = testSprite(16, 16);
  expect(() =>
    applyOps(sprite, [{ type: "set_slice", name: "a", x: 0, y: 0 }]),
  ).toThrow(/needs x, y, width and height/);
  expect(() =>
    applyOps(sprite, [
      {
        type: "set_slice",
        name: "a",
        x: 0,
        y: 0,
        width: 4,
        height: 4,
        center: { x: 2, y: 2, width: 3, height: 1 },
      },
    ]),
  ).toThrow(/inside the 4x4 slice/);
  expect(() =>
    applyOps(sprite, [{ type: "remove_slice", name: "nope" }]),
  ).toThrow(/no slice "nope"/);
});

test("slices move with a canvas resize and are saved", () => {
  const sprite = testSprite(4, 4);
  applyOps(sprite, [
    { type: "set_slice", name: "feet", x: 1, y: 3, width: 2, height: 1 },
    { type: "resize_canvas", width: 8, height: 8, anchor: "center" },
  ]);
  expect(sprite.slices[0]).toMatchObject({ x: 3, y: 5 });
  const copy = deserializeSprite(
    JSON.parse(JSON.stringify(serializeSprite(sprite))),
  );
  expect(copy.slices).toEqual(sprite.slices);
});

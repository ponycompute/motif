import { describe, expect, test } from "bun:test";
import { exportFrames } from "../export/export-target";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { deserializeSprite, serializeSprite } from "../serialize/sprite-json";
import { celKey, playOrder, type Sprite } from "../sprite/sprite";
import { testSprite } from "../test-support";

/** Four frames, F1..F4, each with its own colour at (0,0) so frames can be told apart. */
function fourFrames(): Sprite {
  const sprite = testSprite(2, 2);
  applyOps(sprite, [
    { type: "add_frame" },
    { type: "add_frame" },
    { type: "add_frame" },
    ...["F1", "F2", "F3", "F4"].map((frame, index) => ({
      type: "set_pixels" as const,
      target: { layer: "L1", frame },
      pixels: [{ x: 0, y: 0, color: (index % 3) + 1 }],
    })),
  ]);
  return sprite;
}

const order = (sprite: Sprite) => sprite.frames.map((frame) => frame.id);

describe("move_frame", () => {
  test("moves a frame and its cels, and reverts", () => {
    const sprite = fourFrames();
    const before = serializeSprite(sprite);
    const patches = applyOps(sprite, [
      { type: "move_frame", frame: "F1", index: 2 },
    ]);
    expect(order(sprite)).toEqual(["F2", "F3", "F1", "F4"]);
    expect(
      sprite.cels.get(celKey({ layer: "L1", frame: "F1" }))?.pixels[0],
    ).toBe(1);
    revertPatches(sprite, patches);
    expect(serializeSprite(sprite)).toEqual(before);
  });

  test("tags stay over the same positions", () => {
    const sprite = fourFrames();
    applyOps(sprite, [
      { type: "set_tag", name: "walk", fromFrame: "F2", toFrame: "F3" },
      { type: "move_frame", frame: "F4", index: 0 },
    ]);
    expect(sprite.tags).toEqual([
      { name: "walk", fromFrame: "F1", toFrame: "F2" },
    ]);
  });

  test("moving to where it already is changes nothing", () => {
    const sprite = fourFrames();
    expect(
      applyOps(sprite, [{ type: "move_frame", frame: "F2", index: 1 }]),
    ).toEqual([]);
  });

  test("an index past the end is refused", () => {
    const sprite = fourFrames();
    expect(() =>
      applyOps(sprite, [{ type: "move_frame", frame: "F2", index: 4 }]),
    ).toThrow();
  });
});

describe("tag direction", () => {
  test("set_tag stores a direction, keeps it when left out, and survives saving", () => {
    const sprite = fourFrames();
    applyOps(sprite, [
      {
        type: "set_tag",
        name: "hop",
        fromFrame: "F1",
        toFrame: "F3",
        direction: "pingpong",
      },
      { type: "set_tag", name: "hop", fromFrame: "F2", toFrame: "F4" },
    ]);
    expect(sprite.tags[0]).toEqual({
      name: "hop",
      fromFrame: "F2",
      toFrame: "F4",
      direction: "pingpong",
    });
    expect(deserializeSprite(serializeSprite(sprite)).tags).toEqual(
      sprite.tags,
    );
  });

  test("changing only the direction is an undoable change", () => {
    const sprite = fourFrames();
    applyOps(sprite, [
      { type: "set_tag", name: "hop", fromFrame: "F1", toFrame: "F3" },
    ]);
    const patches = applyOps(sprite, [
      {
        type: "set_tag",
        name: "hop",
        fromFrame: "F1",
        toFrame: "F3",
        direction: "reverse",
      },
    ]);
    expect(patches).toHaveLength(1);
    revertPatches(sprite, patches);
    expect(sprite.tags[0].direction).toBeUndefined();
  });

  test("playOrder", () => {
    expect(playOrder(1, 3)).toEqual([1, 2, 3]);
    expect(playOrder(1, 3, "reverse")).toEqual([3, 2, 1]);
    expect(playOrder(0, 3, "pingpong")).toEqual([0, 1, 2, 3, 2, 1]);
    expect(playOrder(2, 2, "pingpong")).toEqual([2]);
    expect(playOrder(0, 1, "pingpong")).toEqual([0, 1]);
  });

  test("a GIF of a tag plays in its direction; a sprite sheet keeps timeline order", () => {
    const sprite = fourFrames();
    applyOps(sprite, [
      {
        type: "set_tag",
        name: "hop",
        fromFrame: "F1",
        toFrame: "F3",
        direction: "pingpong",
      },
    ]);
    expect(
      exportFrames(sprite, { format: "gif", path: "a.gif", tag: "hop" }),
    ).toEqual(["F1", "F2", "F3", "F2"]);
    expect(
      exportFrames(sprite, {
        format: "spritesheet",
        path: "a.png",
        tag: "hop",
      }),
    ).toEqual(["F1", "F2", "F3"]);
  });
});

test("renaming a tag keeps its frames and direction, and remembered exports follow", () => {
  const sprite = fourFrames();
  applyOps(sprite, [
    {
      type: "set_tag",
      name: "walk",
      fromFrame: "F1",
      toFrame: "F2",
      direction: "reverse",
    },
    { type: "set_tag", name: "idle", fromFrame: "F3", toFrame: "F4" },
  ]);
  sprite.exportTargets = [{ format: "gif", path: "walk.gif", tag: "walk" }];
  const patches = applyOps(sprite, [
    {
      type: "set_tag",
      name: "walk",
      rename: "run",
      fromFrame: "F1",
      toFrame: "F2",
    },
  ]);
  expect(sprite.tags[0]).toEqual({
    name: "run",
    fromFrame: "F1",
    toFrame: "F2",
    direction: "reverse",
  });
  expect(sprite.exportTargets[0].tag).toBe("run");
  for (const rename of ["idle", " "]) {
    expect(() =>
      applyOps(sprite, [
        {
          type: "set_tag",
          name: "run",
          rename,
          fromFrame: "F1",
          toFrame: "F2",
        },
      ]),
    ).toThrow(/tag/);
  }
  revertPatches(sprite, patches);
  expect(sprite.exportTargets[0].tag).toBe("walk");
});

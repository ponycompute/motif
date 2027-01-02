import { expect, test } from "bun:test";
import { applyOps } from "../history/transaction";
import { deserializeSprite, serializeSprite } from "../serialize/sprite-json";
import { createSprite, type Sprite } from "../sprite/sprite";
import { captureStructure, restoreStructure } from "../structure/structure";

function annotated(): Sprite {
  const sprite = createSprite({
    id: "s",
    name: "s",
    width: 2,
    height: 2,
    palette: ["#ff0000"],
  });
  applyOps(sprite, [
    { type: "add_layer" },
    { type: "set_tag", name: "walk", fromFrame: "F1", toFrame: "F1" },
    { type: "set_slice", name: "hit", x: 0, y: 0, width: 1, height: 1 },
  ]);
  sprite.userData = { text: "sprite" };
  sprite.externalFiles = "AAAA";
  sprite.colorNames = { "#ff0000": ["Blood"] };
  sprite.layers[1].asepriteFlags = 0;
  sprite.layers[0].userData = { text: "layer" };
  sprite.tags[0].userData = { text: "tag" };
  sprite.slices[0].userData = { text: "slice" };
  sprite.celUserData = { "L1:F1": { text: "cel" }, "L2:F1": { text: "two" } };
  return sprite;
}

test("user data survives edits to what it is attached to", () => {
  const sprite = annotated();
  applyOps(sprite, [
    { type: "update_layer", layer: "L1", name: "Body", opacity: 0.5 },
    {
      type: "set_tag",
      name: "walk",
      rename: "run",
      fromFrame: "F1",
      toFrame: "F1",
    },
    { type: "set_slice", name: "hit", rename: "box", width: 2 },
  ]);
  expect(sprite.layers[0].userData).toEqual({ text: "layer" });
  expect(sprite.tags[0]).toMatchObject({
    name: "run",
    userData: { text: "tag" },
  });
  expect(sprite.slices[0]).toMatchObject({
    name: "box",
    userData: { text: "slice" },
  });
});

test("a cel's user data is copied with its frame, goes with its layer, and comes back on undo", () => {
  const sprite = annotated();
  applyOps(sprite, [{ type: "add_frame", copyOf: "F1" }]);
  expect(sprite.celUserData?.["L1:F2"]).toEqual({ text: "cel" });
  const before = captureStructure(sprite);
  applyOps(sprite, [{ type: "remove_layer", layer: "L1" }]);
  expect(Object.keys(sprite.celUserData ?? {}).sort()).toEqual([
    "L2:F1",
    "L2:F2",
  ]);
  restoreStructure(sprite, before);
  expect(sprite.celUserData?.["L1:F1"]).toEqual({ text: "cel" });
});

test("user data is saved in the document", () => {
  const sprite = annotated();
  const json = JSON.parse(JSON.stringify(serializeSprite(sprite)));
  expect(deserializeSprite(json)).toEqual(sprite);
});

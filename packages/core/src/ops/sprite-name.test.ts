import { expect, test } from "bun:test";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { createSprite } from "../sprite/sprite";

test("set_sprite_name renames the document, trimmed, and undoes", () => {
  const sprite = createSprite({
    id: "s",
    name: "Untitled",
    width: 2,
    height: 2,
    palette: [],
  });
  const patches = applyOps(sprite, [
    { type: "set_sprite_name", name: "  Knight " },
  ]);
  expect(sprite.name).toBe("Knight");
  revertPatches(sprite, patches);
  expect(sprite.name).toBe("Untitled");
  expect(() =>
    applyOps(sprite, [{ type: "set_sprite_name", name: "   " }]),
  ).toThrow(/1 to 80 characters/);
  expect(
    applyOps(sprite, [{ type: "set_sprite_name", name: "Untitled" }]),
  ).toEqual([]);
});

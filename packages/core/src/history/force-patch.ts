import type { Patch } from "../ops/op";
import type { Sprite } from "../sprite/sprite";
import { restoreStructure } from "../structure/structure";

/**
 * Puts the part of the sprite a patch covers into its `before` or `after` state without
 * asking whether anything changed in between. For rolling back work that just happened.
 */
export function forcePatch(
  sprite: Sprite,
  patch: Patch,
  side: "before" | "after",
): void {
  switch (patch.kind) {
    case "pixels": {
      const cel = sprite.cels.get(patch.celKey);
      if (!cel) {
        return;
      }
      const { rect } = patch;
      for (let row = 0; row < rect.height; row++) {
        const start = row * rect.width;
        cel.pixels.set(
          patch[side].subarray(start, start + rect.width),
          (rect.y + row) * sprite.width + rect.x,
        );
      }
      return;
    }
    case "palette":
      sprite.palette.colors = [...patch[side]];
      return;
    case "structure": {
      const [toDelete, toRestore] =
        side === "before"
          ? [patch.celsAdded, patch.celsRemoved]
          : [patch.celsRemoved, patch.celsAdded];
      for (const cel of toDelete) {
        sprite.cels.delete(cel.key);
      }
      for (const cel of toRestore) {
        sprite.cels.set(cel.key, { pixels: cel.pixels.slice() });
      }
      restoreStructure(sprite, patch[side]);
      return;
    }
  }
}

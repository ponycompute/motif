import { MotifError } from "../errors";
import type { Patch, PixelPatch, StructurePatch } from "../ops/op";
import { createPixelWriter } from "../ops/pixel-writer";
import type { Sprite } from "../sprite/sprite";
import { captureStructure, structuresEqual } from "../structure/structure";
import { forcePatch } from "./force-patch";

export interface RevertResult {
  /** What the revert itself changed, so a revert is undoable like any other edit. */
  patches: Patch[];
  restoredPixels: number;
  /** Pixels left alone because something drew over them after the reverted edit. */
  skippedPixels: number;
}

function countChanged(patch: PixelPatch): number {
  let count = 0;
  for (let offset = 0; offset < patch.before.length; offset++) {
    if (patch.before[offset] !== patch.after[offset]) {
      count++;
    }
  }
  return count;
}

function revertPixels(
  sprite: Sprite,
  patch: PixelPatch,
  result: RevertResult,
): void {
  const changedCount = countChanged(patch);
  const cel = sprite.cels.get(patch.celKey);
  if (!cel) {
    result.skippedPixels += changedCount;
    return;
  }
  const writer = createPixelWriter(
    patch.celKey,
    cel,
    sprite.width,
    sprite.height,
  );
  const { rect } = patch;
  let restored = 0;
  for (let row = 0; row < rect.height; row++) {
    for (let column = 0; column < rect.width; column++) {
      const offset = row * rect.width + column;
      const before = patch.before[offset];
      const after = patch.after[offset];
      if (before === after) {
        continue;
      }
      const x = rect.x + column;
      const y = rect.y + row;
      if (cel.pixels[y * sprite.width + x] === after) {
        writer.set(x, y, before);
        restored++;
      }
    }
  }
  result.restoredPixels += restored;
  result.skippedPixels += changedCount - restored;
  const revertPatch = writer.finish();
  if (revertPatch) {
    result.patches.push(revertPatch);
  }
}

function highestIndexInUse(sprite: Sprite): number {
  let highest = 0;
  for (const cel of sprite.cels.values()) {
    for (const color of cel.pixels) {
      if (color > highest) {
        highest = color;
      }
    }
  }
  return highest;
}

function revertStructure(
  sprite: Sprite,
  patch: StructurePatch,
): StructurePatch {
  // Cels this revert deletes are kept as they are now, so redoing brings back any drawing
  // done on them in the meantime.
  const celsRemoved = patch.celsAdded.map((cel) => ({
    key: cel.key,
    pixels: sprite.cels.get(cel.key)?.pixels.slice() ?? cel.pixels,
  }));
  forcePatch(sprite, patch, "before");
  return {
    kind: "structure",
    before: patch.after,
    after: patch.before,
    celsAdded: patch.celsRemoved,
    celsRemoved,
  };
}

/**
 * Undoes `patches` (given in the order they were applied) without clobbering later work.
 *
 * Pixels: a pixel goes back to its `before` value only if it still holds the `after`
 * value the patch gave it, so reverting the most recent edit restores it exactly and
 * reverting an older one leaves anything drawn over it since.
 *
 * Palette and structure cannot be merged that way: they are reverted only if they are
 * still exactly as the patch left them. Otherwise nothing is changed and a
 * `revert_conflict` error says why.
 */
export function revertPatches(
  sprite: Sprite,
  patches: readonly Patch[],
): RevertResult {
  const result: RevertResult = {
    patches: [],
    restoredPixels: 0,
    skippedPixels: 0,
  };
  const conflict = (reason: string): never => {
    // Put back whatever this call already reverted before reporting the conflict.
    for (let index = result.patches.length - 1; index >= 0; index--) {
      forcePatch(sprite, result.patches[index], "before");
    }
    throw new MotifError("revert_conflict", reason);
  };

  for (let patchIndex = patches.length - 1; patchIndex >= 0; patchIndex--) {
    const patch = patches[patchIndex];
    switch (patch.kind) {
      case "pixels":
        revertPixels(sprite, patch, result);
        break;
      case "palette": {
        const current = sprite.palette.colors;
        if (
          current.length !== patch.after.length ||
          current.some((color, index) => color !== patch.after[index])
        ) {
          conflict(
            "The palette has been changed again since this edit, so it cannot be reverted on its own. Revert the later palette edits first.",
          );
        }
        if (highestIndexInUse(sprite) >= patch.before.length) {
          conflict(
            "Pixels have been drawn with the colours this edit added. Replace or erase them first.",
          );
        }
        sprite.palette.colors = [...patch.before];
        result.patches.push({
          kind: "palette",
          before: patch.after,
          after: patch.before,
        });
        break;
      }
      case "structure":
        if (!structuresEqual(captureStructure(sprite), patch.after)) {
          conflict(
            "Layers, frames or tags have been changed again since this edit, so it cannot be reverted on its own. Revert the later changes first.",
          );
        }
        result.patches.push(revertStructure(sprite, patch));
        break;
    }
  }
  return result;
}

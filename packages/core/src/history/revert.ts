import { MotifError } from "../errors";
import { highestIndexInUse } from "../ops/apply-palette-op";
import type { Patch, PixelPatch, StructurePatch } from "../ops/op";
import { createPixelWriter } from "../ops/pixel-writer";
import { linkedKeys, linkTarget } from "../sprite/cel-links";
import { toGray } from "../sprite/color-mode";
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
  const resizedSince =
    patch.canvas !== undefined &&
    (patch.canvas.width !== sprite.width ||
      patch.canvas.height !== sprite.height);
  // Indices and RGBA words cannot be compared, so an edit from before a switch between
  // indexed and direct colour stays.
  const convertedSince =
    cel !== undefined &&
    cel.pixels instanceof Uint32Array !== patch.after instanceof Uint32Array;
  if (!cel || resizedSince || convertedSince) {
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
      const after = patch.after[offset];
      if (patch.before[offset] === after) {
        continue;
      }
      const before =
        sprite.colorMode === "grayscale"
          ? toGray(patch.before[offset])
          : patch.before[offset];
      // The palette may have been shortened since; its dropped colours cannot come back.
      if (
        sprite.colorMode === "indexed" &&
        before >= sprite.palette.colors.length
      ) {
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

/** A resize swaps out every cel, so undoing one would drop anything drawn on the new cels. */
function resizedWithDrawingSince(
  sprite: Sprite,
  patch: StructurePatch,
): boolean {
  if (
    patch.before.width === patch.after.width &&
    patch.before.height === patch.after.height
  ) {
    return false;
  }
  return patch.celsAdded.some((snapshot) => {
    const current = sprite.cels.get(snapshot.key)?.pixels;
    return (
      !current ||
      current.some((value, index) => value !== snapshot.pixels[index])
    );
  });
}

/**
 * Cels the patch swapped for new ones (unlinked, or converted to another colour mode) come
 * back as they were, which would drop anything drawn on them since. A drawing another cel
 * still shares, as after linking, is not lost.
 */
function drawnOnSwappedCels(sprite: Sprite, patch: StructurePatch): boolean {
  const removed = new Set(patch.celsRemoved.map((cel) => cel.key));
  const added = new Set(patch.celsAdded.map((cel) => cel.key));
  return patch.celsAdded.some((snapshot) => {
    const current = sprite.cels.get(snapshot.key);
    return (
      removed.has(snapshot.key) &&
      current?.pixels.some(
        (value, index) => value !== snapshot.pixels[index],
      ) &&
      linkedKeys(sprite.cels, snapshot.key).every((key) => added.has(key))
    );
  });
}

/** Whether what the revert brings back uses palette indices the palette no longer has. */
function needsDroppedColors(sprite: Sprite, patch: StructurePatch): boolean {
  if ((patch.before.colorMode ?? "indexed") !== "indexed") {
    return false;
  }
  const size = sprite.palette.colors.length;
  return (
    patch.celsRemoved.some((cel) =>
      cel.pixels.some((color) => color >= size),
    ) ||
    (patch.before.tilesets ?? []).some(({ tiles }) =>
      tiles.some((tile) => tile.some((color) => color >= size)),
    )
  );
}

/** Whether someone drew on a layer or frame the patch added, once the edits being reverted are gone. */
function drawnOnAddedCels(sprite: Sprite, patch: StructurePatch): boolean {
  return patch.celsAdded.some((snapshot) =>
    sprite.cels
      .get(snapshot.key)
      ?.pixels.some((value, index) => value !== snapshot.pixels[index]),
  );
}

const startsWith = (colors: readonly string[], start: readonly string[]) =>
  start.every((color, index) => colors[index] === color);

export interface RevertOptions {
  /**
   * For reverting several edits at once, where other people may have worked in between.
   * Colours the edits added stay when they are in use or the palette has changed since, and
   * layers or frames the edits added are not removed while they hold someone else's drawing.
   */
  protectOthersWork?: boolean;
}

function revertStructure(
  sprite: Sprite,
  patch: StructurePatch,
): StructurePatch {
  // Cels this revert deletes are kept as they are now, so redoing brings back any drawing
  // done on them in the meantime.
  const leaving = new Set(patch.celsAdded.map((cel) => cel.key));
  const celsRemoved = patch.celsAdded.map((cel) => {
    const linkedTo = linkTarget(
      sprite.cels,
      cel.key,
      (partner) => !leaving.has(partner),
    );
    return {
      key: cel.key,
      pixels: sprite.cels.get(cel.key)?.pixels.slice() ?? cel.pixels,
      ...(linkedTo ? { linkedTo } : {}),
    };
  });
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
 * `revert_conflict` error says why. `protectOthersWork` adjusts this.
 */
export function revertPatches(
  sprite: Sprite,
  patches: readonly Patch[],
  options: RevertOptions = {},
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
        const changedSince =
          current.length !== patch.after.length ||
          current.some((color, index) => color !== patch.after[index]);
        const inUse = highestIndexInUse(sprite) >= patch.before.length;
        if (
          options.protectOthersWork &&
          (changedSince || inUse) &&
          startsWith(patch.after, patch.before) &&
          startsWith(current, patch.before)
        ) {
          // The edit only added colours, so leaving them there changes nothing drawn.
          break;
        }
        if (changedSince) {
          conflict(
            "The palette has been changed again since this edit, so it cannot be reverted on its own. Revert the later palette edits first.",
          );
        }
        if (inUse) {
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
        if (resizedWithDrawingSince(sprite, patch)) {
          conflict(
            "Pixels have been drawn since the canvas was resized, and undoing the resize would lose them. Revert the later drawing first.",
          );
        }
        if (drawnOnSwappedCels(sprite, patch)) {
          conflict(
            "Pixels have been drawn on the cels this edit changed, and undoing it would lose them. Revert the later drawing first.",
          );
        }
        if (options.protectOthersWork && drawnOnAddedCels(sprite, patch)) {
          conflict(
            "Someone else has drawn on a layer or frame this work added, and undoing it would lose their drawing. Revert single edits instead.",
          );
        }
        if (needsDroppedColors(sprite, patch)) {
          conflict(
            "The palette has been shortened since this edit, and undoing it would bring back pixels that use the dropped colours. Revert the palette edit first.",
          );
        }
        result.patches.push(revertStructure(sprite, patch));
        break;
    }
  }
  return result;
}

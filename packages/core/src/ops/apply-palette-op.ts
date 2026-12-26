import { MotifError } from "../errors";
import { normalizeHexColor } from "../palette/color";
import { MAX_PALETTE_SIZE, type Sprite } from "../sprite/sprite";
import type { PaletteOp, PalettePatch } from "./op";

/** The largest palette index any cel, or any tile of a tileset, uses. */
export function highestIndexInUse(sprite: Sprite): number {
  if (sprite.colorMode !== "indexed") {
    // Pixels hold their own colours, so any swatch can go.
    return 0;
  }
  let highest = 0;
  for (const cel of sprite.cels.values()) {
    for (const color of cel.pixels) {
      if (color > highest) {
        highest = color;
      }
    }
  }
  // A tile can be unplaced, or partly past the canvas edge, so no cel shows its colours.
  for (const { tiles } of sprite.tilesets) {
    for (const tile of tiles) {
      for (const color of tile) {
        if (color > highest) {
          highest = color;
        }
      }
    }
  }
  return highest;
}

export function applyPaletteOp(
  sprite: Sprite,
  op: PaletteOp,
): PalettePatch | null {
  const before = [...sprite.palette.colors];
  const after = [...before];
  switch (op.type) {
    case "set_palette_color":
      if (
        !Number.isInteger(op.index) ||
        op.index < 1 ||
        op.index >= before.length
      ) {
        throw new MotifError(
          "invalid_color",
          `set_palette_color: ${op.index} is not an editable palette index. Use 1 to ${before.length - 1}; index 0 is always transparent.`,
        );
      }
      after[op.index] = normalizeHexColor(op.color);
      break;
    case "add_palette_colors":
      if (before.length + op.colors.length > MAX_PALETTE_SIZE) {
        throw new MotifError(
          "invalid_argument",
          `add_palette_colors: the palette has ${before.length - 1} colours and holds at most ${MAX_PALETTE_SIZE - 1}; cannot add ${op.colors.length}.`,
        );
      }
      after.push(...op.colors.map(normalizeHexColor));
      break;
    case "set_palette": {
      if (op.colors.length < 1 || op.colors.length + 1 > MAX_PALETTE_SIZE) {
        throw new MotifError(
          "invalid_argument",
          `set_palette: give 1 to ${MAX_PALETTE_SIZE - 1} colours; got ${op.colors.length}.`,
        );
      }
      const highest = highestIndexInUse(sprite);
      if (highest > op.colors.length) {
        throw new MotifError(
          "invalid_argument",
          `set_palette: pixels use index ${highest}, but the new palette ends at ${op.colors.length}. Recolour those pixels first, or give at least ${highest} colours.`,
        );
      }
      after.length = 1;
      after.push(...op.colors.map(normalizeHexColor));
      break;
    }
  }
  if (
    after.length === before.length &&
    after.every((color, index) => color === before[index])
  ) {
    return null;
  }
  sprite.palette.colors = after;
  return { kind: "palette", before, after: [...after] };
}

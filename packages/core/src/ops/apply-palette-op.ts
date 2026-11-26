import { MotifError } from "../errors";
import { normalizeHexColor } from "../palette/color";
import { MAX_PALETTE_SIZE, type Sprite } from "../sprite/sprite";
import type { PaletteOp, PalettePatch } from "./op";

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

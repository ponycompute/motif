import {
  type ColorMode,
  colorsInUse,
  packHex,
  rgbaToHex,
} from "../sprite/color-mode";
import { MAX_PALETTE_SIZE, type Sprite } from "../sprite/sprite";
import type { Op } from "./op";

/** Every colour in the cels and in the tilesets, whose tiles may not all be placed. */
function spriteColorsInUse(sprite: Sprite): number[] {
  return colorsInUse([
    ...sprite.cels.values(),
    ...sprite.tilesets.flatMap(({ tiles }) =>
      tiles.map((tile) => ({ pixels: Uint32Array.from(tile) })),
    ),
  ]);
}

/**
 * The ops that switch a sprite to another colour mode. Going to indexed, the colours the
 * drawing uses are added to the palette first, as far as it has room, so they survive
 * exactly; any left over become the nearest palette colour.
 */
export function colorModeOps(
  sprite: Sprite,
  mode: ColorMode,
): Extract<Op, { type: "add_palette_colors" | "set_color_mode" }>[] {
  if (mode === sprite.colorMode) {
    return [];
  }
  const ops: ReturnType<typeof colorModeOps> = [];
  if (mode === "indexed") {
    const swatches = new Set(sprite.palette.colors.slice(1).map(packHex));
    const room = MAX_PALETTE_SIZE - sprite.palette.colors.length;
    const missing = spriteColorsInUse(sprite).filter(
      (word) => !swatches.has(word),
    );
    if (missing.length > 0 && room > 0) {
      ops.push({
        type: "add_palette_colors",
        colors: missing.slice(0, room).map(rgbaToHex),
      });
    }
  }
  ops.push({ type: "set_color_mode", mode });
  return ops;
}

/** How many colours a switch to indexed could not keep exactly (they get the nearest). */
export function colorsLostToIndexed(sprite: Sprite): number {
  if (sprite.colorMode === "indexed") {
    return 0;
  }
  const swatches = new Set(sprite.palette.colors.slice(1).map(packHex));
  const missing = spriteColorsInUse(sprite).filter(
    (word) => !swatches.has(word),
  ).length;
  return Math.max(
    0,
    missing - (MAX_PALETTE_SIZE - sprite.palette.colors.length),
  );
}

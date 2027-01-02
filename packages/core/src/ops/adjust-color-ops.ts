import { MotifError } from "../errors";
import { type Clip, isInClip } from "../geometry/clip";
import { adjustColor, type ColorAdjustment } from "../palette/adjust-color";
import {
  isDirectColor,
  nearestPaletteIndex,
  packHex,
  rgbaToHex,
  toGray,
} from "../sprite/color-mode";
import {
  type CelTarget,
  getCel,
  MAX_PALETTE_SIZE,
  type Sprite,
} from "../sprite/sprite";
import type { PaletteOp, PixelOp, PixelWrite } from "./op";

function requireAdjustment(adjustment: ColorAdjustment): void {
  const { hue = 0, saturation = 0, lightness = 0 } = adjustment;
  if (
    !Number.isFinite(hue) ||
    !(Math.abs(saturation) <= 100) ||
    !(Math.abs(lightness) <= 100)
  ) {
    throw new MotifError(
      "invalid_argument",
      "Adjusting colours: hue is in degrees, and saturation and lightness go from -100 to 100.",
    );
  }
}

/** The colours, as stored, that a cel uses inside `region`, without transparent. */
export function colorsInRegion(
  sprite: Sprite,
  target: CelTarget,
  region?: Clip,
): Set<number> {
  const { pixels } = getCel(sprite, target);
  const used = new Set<number>();
  for (let index = 0; index < pixels.length; index++) {
    const color = pixels[index];
    if (
      color !== 0 &&
      (!region ||
        isInClip(
          region,
          index % sprite.width,
          Math.floor(index / sprite.width),
        ))
    ) {
      used.add(color);
    }
  }
  return used;
}

/**
 * The ops that adjust an indexed sprite's palette colours, and so every pixel drawn in them
 * on every layer and frame. `only` limits it to some palette indices.
 */
export function adjustPaletteOps(
  sprite: Sprite,
  adjustment: ColorAdjustment,
  only?: ReadonlySet<number>,
): Extract<PaletteOp, { type: "set_palette_color" }>[] {
  requireAdjustment(adjustment);
  if (isDirectColor(sprite.colorMode)) {
    throw new MotifError(
      "invalid_argument",
      `In ${sprite.colorMode === "rgb" ? "an rgb" : "a grayscale"} sprite the pixels hold their own colours, so adjusting the palette would not change the drawing. Adjust the pixels instead.`,
    );
  }
  return sprite.palette.colors.flatMap((hex, index) => {
    if (index === 0 || (only && !only.has(index))) {
      return [];
    }
    const before = packHex(hex);
    const after = adjustColor(before, adjustment);
    return after === before
      ? []
      : [{ type: "set_palette_color", index, color: rgbaToHex(after) }];
  });
}

export interface PixelAdjustment {
  /** The palette colours to add, if any, then the pixels to repaint in each cel. */
  ops: (
    | Extract<PaletteOp, { type: "add_palette_colors" }>
    | Extract<PixelOp, { type: "set_pixels" }>
  )[];
  /** Colours an indexed sprite's palette gains, as hex. */
  added: string[];
  /** Colours that did not fit in the palette and become the nearest one in it. */
  approximated: number;
}

/**
 * The ops that adjust the pixels of these cels and nothing else. In an indexed sprite the
 * adjusted colours that the palette lacks are added to it, once for all the cels, while there
 * is room. `only` limits it to pixels of some colours, as stored.
 */
export function adjustPixelOps(
  sprite: Sprite,
  targets: readonly CelTarget[],
  adjustment: ColorAdjustment,
  { region, only }: { region?: Clip; only?: ReadonlySet<number> } = {},
): PixelAdjustment {
  requireAdjustment(adjustment);
  const { colors } = sprite.palette;
  const added: string[] = [];
  let approximated = 0;
  const next = new Map<number, number>();

  const adjustIndex = (index: number): number => {
    const before = packHex(colors[index]);
    const after = adjustColor(before, adjustment);
    if (after === before) {
      return index;
    }
    const palette = [...colors, ...added];
    const existing = palette.findIndex(
      (hex, at) => at > 0 && packHex(hex) === after,
    );
    if (existing > 0) {
      return existing;
    }
    if (palette.length < MAX_PALETTE_SIZE) {
      added.push(rgbaToHex(after));
      return palette.length;
    }
    approximated++;
    return nearestPaletteIndex(palette, after);
  };
  const used = targets.flatMap((target) => [
    ...colorsInRegion(sprite, target, region),
  ]);
  for (const color of used) {
    if (next.has(color) || (only && !only.has(color))) {
      continue;
    }
    if (sprite.colorMode === "indexed") {
      next.set(color, adjustIndex(color));
    } else {
      const after = adjustColor(color, adjustment);
      next.set(color, sprite.colorMode === "grayscale" ? toGray(after) : after);
    }
  }

  const repaints = targets.flatMap((target) => {
    const { pixels } = getCel(sprite, target);
    const writes: PixelWrite[] = [];
    for (let index = 0; index < pixels.length; index++) {
      const color = next.get(pixels[index]);
      if (color === undefined || color === pixels[index]) {
        continue;
      }
      const x = index % sprite.width;
      const y = Math.floor(index / sprite.width);
      if (!region || isInClip(region, x, y)) {
        writes.push({ x, y, color });
      }
    }
    return writes.length > 0
      ? [{ type: "set_pixels" as const, target, pixels: writes }]
      : [];
  });
  return {
    ops: [
      ...(added.length > 0
        ? [{ type: "add_palette_colors" as const, colors: added }]
        : []),
      ...repaints,
    ],
    added,
    approximated,
  };
}

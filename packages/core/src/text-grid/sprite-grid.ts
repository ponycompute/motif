import { MotifError } from "../errors";
import type { PixelGrid } from "../ops/op";
import { isDirectColor, packHex, rgbaToHex } from "../sprite/color-mode";
import type { Sprite } from "../sprite/sprite";
import { formatTextGrid } from "./encode";

/**
 * The colour a palette index paints in this sprite: the index itself when indexed, the
 * swatch's RGBA word in rgb and grayscale sprites (whose pixels hold colours, not indices).
 */
export function spriteColor(sprite: Sprite, index: number): number {
  if (!isDirectColor(sprite.colorMode)) {
    return index;
  }
  const swatch = sprite.palette.colors[index];
  if (!Number.isInteger(index) || index < 0 || swatch === undefined) {
    throw new MotifError(
      "invalid_color",
      `${index} is not a palette index. Use 0 (transparent) to ${sprite.palette.colors.length - 1}.`,
    );
  }
  return index === 0 ? 0 : packHex(swatch);
}

/** A grid of palette indices as this sprite stores it. */
export function gridForSprite(sprite: Sprite, grid: PixelGrid): PixelGrid {
  if (!isDirectColor(sprite.colorMode)) {
    return grid;
  }
  const words = sprite.palette.colors.map((_, index) =>
    spriteColor(sprite, index),
  );
  const pixels = new Uint32Array(grid.pixels.length);
  grid.pixels.forEach((index, at) => {
    const word = words[index];
    if (word === undefined) {
      throw new MotifError(
        "invalid_color",
        `${index} is not a palette index. Use 0 (transparent) to ${words.length - 1}.`,
      );
    }
    pixels[at] = word;
  });
  return { ...grid, pixels };
}

/**
 * A region as an agent reads it, in any colour mode. In rgb and grayscale sprites each
 * pixel is shown as the palette swatch of that colour; colours that are not swatches get
 * numbers after the palette's, listed in the legend.
 */
export function formatSpriteGrid(
  sprite: Sprite,
  grid: PixelGrid,
  origin: { x: number; y: number },
): string {
  if (!isDirectColor(sprite.colorMode)) {
    return formatTextGrid(grid, origin, sprite.palette);
  }
  const colors = [...sprite.palette.colors];
  const indexOf = new Map<number, number>([[0, 0]]);
  colors.forEach((hex, index) => {
    if (index > 0) {
      const word = packHex(hex);
      if (!indexOf.has(word)) {
        indexOf.set(word, index);
      }
    }
  });
  const indices = new Uint16Array(grid.pixels.length);
  grid.pixels.forEach((word, at) => {
    let index = indexOf.get(word);
    if (index === undefined) {
      index = colors.length;
      colors.push(rgbaToHex(word));
      indexOf.set(word, index);
    }
    indices[at] = index;
  });
  if (colors.length > 256) {
    throw new MotifError(
      "invalid_argument",
      "This region has too many different colours to show as a text grid. Read a smaller region, or take a screenshot.",
    );
  }
  const extra = colors.length - sprite.palette.colors.length;
  const text = formatTextGrid(
    { ...grid, pixels: indices as unknown as Uint8Array },
    origin,
    { colors },
  );
  return extra > 0
    ? `${text}\n(${extra} colour${extra === 1 ? "" : "s"} after index ${sprite.palette.colors.length - 1} are not palette swatches; add them to the palette to paint with them.)`
    : text;
}

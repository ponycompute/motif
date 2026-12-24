import {
  type ColorMode,
  convertPixels,
  type PixelData,
  type Sprite,
} from "@motif/core";

/** The document copied pixels came from, so pasting elsewhere can keep their colours. */
export interface PixelSource {
  spriteId: string;
  colorMode: ColorMode;
  palette: readonly string[];
}

export function pixelSource(sprite: Sprite): PixelSource {
  return {
    spriteId: sprite.id,
    colorMode: sprite.colorMode,
    palette: [...sprite.palette.colors],
  };
}

function samePalette(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((color, index) => color === b[index]);
}

/**
 * Copied pixels as the sprite they are pasted into stores them. Palette indices carry over
 * only within one document (or between equal palettes) and while the palette still has
 * them; otherwise the colours they had when copied are matched to the sprite.
 */
export function pixelsForSprite(
  pixels: PixelData,
  source: PixelSource,
  sprite: Sprite,
): PixelData {
  const { colorMode } = sprite;
  const colors = sprite.palette.colors;
  if (source.colorMode === colorMode) {
    const sameMeaning =
      colorMode !== "indexed" ||
      ((source.spriteId === sprite.id || samePalette(source.palette, colors)) &&
        pixels.every((index) => index < colors.length));
    if (sameMeaning) {
      return pixels;
    }
  }
  return convertPixels(
    convertPixels(pixels, source.colorMode, "rgb", source.palette),
    "rgb",
    colorMode,
    colors,
  );
}

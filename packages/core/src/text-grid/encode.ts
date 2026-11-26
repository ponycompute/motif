import { MotifError } from "../errors";
import { intersectRects, type Rect } from "../geometry/rect";
import type { PixelGrid } from "../ops/op";
import { copyRegion } from "../ops/pixel-writer";
import {
  type CelTarget,
  getCel,
  type Palette,
  type Sprite,
} from "../sprite/sprite";
import {
  COMPACT_ALPHABET,
  type TextGridMode,
  textGridModeFor,
  WIDE_TRANSPARENT,
} from "./alphabet";

/** Copies a region of a cel. The region is clipped to the canvas. */
export function readRegion(
  sprite: Sprite,
  target: CelTarget,
  rect?: Rect,
): { rect: Rect; grid: PixelGrid } {
  const canvas: Rect = {
    x: 0,
    y: 0,
    width: sprite.width,
    height: sprite.height,
  };
  const clipped = rect ? intersectRects(rect, canvas) : canvas;
  if (!clipped) {
    throw new MotifError(
      "invalid_argument",
      `The region is outside the ${sprite.width}x${sprite.height} canvas.`,
    );
  }
  const cel = getCel(sprite, target);
  return {
    rect: clipped,
    grid: {
      width: clipped.width,
      height: clipped.height,
      pixels: copyRegion(cel.pixels, sprite.width, clipped),
    },
  };
}

function encodeCell(color: number, mode: TextGridMode): string {
  if (mode === "compact") {
    return COMPACT_ALPHABET[color];
  }
  return color === 0 ? WIDE_TRANSPARENT : color.toString(16).padStart(2, "0");
}

/** The bare rows, with no legend or rulers: the same notation `decodeRows` reads. */
export function encodeRows(grid: PixelGrid, mode: TextGridMode): string[] {
  const rows: string[] = [];
  for (let row = 0; row < grid.height; row++) {
    const cells: string[] = [];
    for (let column = 0; column < grid.width; column++) {
      cells.push(encodeCell(grid.pixels[row * grid.width + column], mode));
    }
    rows.push(cells.join(mode === "compact" ? "" : " "));
  }
  return rows;
}

export function formatLegend(palette: Palette, mode: TextGridMode): string {
  const entries = palette.colors
    .slice(1)
    .map((color, offset) => `${encodeCell(offset + 1, mode)} ${color}`);
  const transparent = mode === "compact" ? "." : WIDE_TRANSPARENT;
  return [`${transparent} transparent`, ...entries].join(" | ");
}

/**
 * A region as an agent reads it: palette legend, column ruler, then one numbered row per
 * line. Ruler and row numbers are absolute canvas coordinates.
 */
export function formatTextGrid(
  grid: PixelGrid,
  origin: { x: number; y: number },
  palette: Palette,
): string {
  const mode = textGridModeFor(palette.colors.length);
  const lastRow = origin.y + grid.height - 1;
  const lastColumn = origin.x + grid.width - 1;
  const gutterWidth = String(lastRow).length;
  const gutter = (label: string): string => `${label.padStart(gutterWidth)}  `;
  const cellWidth = mode === "compact" ? 1 : 2;
  const separator = mode === "compact" ? "" : " ";

  const lines = [`palette: ${formatLegend(palette, mode)}`];
  // The column ruler is written vertically, one line per digit place, most significant first.
  const digitCount = String(lastColumn).length;
  for (let place = digitCount - 1; place >= 0; place--) {
    const digits: string[] = [];
    for (let column = origin.x; column <= lastColumn; column++) {
      const digit = Math.floor(column / 10 ** place) % 10;
      const isLeadingZero = place > 0 && column < 10 ** place;
      digits.push((isLeadingZero ? " " : String(digit)).padStart(cellWidth));
    }
    lines.push(
      `${gutter(place === digitCount - 1 ? "x" : "")}${digits.join(separator)}`.trimEnd(),
    );
  }
  encodeRows(grid, mode).forEach((row, index) => {
    lines.push(`${gutter(String(origin.y + index))}${row}`);
  });
  return lines.join("\n");
}

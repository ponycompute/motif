import { diffMask, MotifError, type Sprite } from "@motif/core";
import { digitsWidth, GLYPH_HEIGHT, plotDigits } from "./digit-font";
import { renderSnapshot } from "./render-snapshot";

export interface ContactSheetOptions {
  /** Frame ids in the order to show them. */
  frames: string[];
  /** Screen pixels per sprite pixel. Defaults to the largest that keeps the sheet near 1024px wide. */
  scale?: number;
  /** Tiles per row. Defaults to a near-square layout. */
  columns?: number;
  /** Outline what changed from the previous tile (the first tile is compared with the last, as the loop does). */
  showChanges?: boolean;
}

export interface ContactSheet {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  scale: number;
  columns: number;
}

const TARGET_WIDTH = 1024;
const MAX_SCALE = 16;
const FONT_SCALE = 2;
const GAP = 8;
const LABEL_HEIGHT = GLYPH_HEIGHT * FONT_SCALE + 6;
const BACKGROUND = [24, 24, 28] as const;
const LABEL_COLOR = [235, 235, 240] as const;

/**
 * Every frame side by side, each labelled with its id, so an agent can judge an animation
 * in one image: does the motion read, does anything jump or vanish between frames.
 */
export function renderContactSheet(
  sprite: Sprite,
  options: ContactSheetOptions,
): ContactSheet {
  const { frames } = options;
  if (frames.length === 0) {
    throw new MotifError(
      "invalid_argument",
      "A contact sheet needs at least one frame.",
    );
  }
  const columns = Math.max(
    1,
    Math.min(
      frames.length,
      options.columns ?? Math.ceil(Math.sqrt(frames.length)),
    ),
  );
  const rows = Math.ceil(frames.length / columns);
  const autoScale = Math.floor(
    (TARGET_WIDTH - GAP * (columns + 1)) / (sprite.width * columns),
  );
  const scale = Math.max(
    1,
    Math.min(MAX_SCALE, Math.floor(options.scale ?? autoScale)),
  );
  const tileWidth = sprite.width * scale;
  const tileHeight = sprite.height * scale;
  const width = GAP + columns * (tileWidth + GAP);
  const height = GAP + rows * (LABEL_HEIGHT + tileHeight + GAP);
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < rgba.length; offset += 4) {
    rgba[offset] = BACKGROUND[0];
    rgba[offset + 1] = BACKGROUND[1];
    rgba[offset + 2] = BACKGROUND[2];
    rgba[offset + 3] = 255;
  }

  frames.forEach((frame, position) => {
    const previous = frames[(position - 1 + frames.length) % frames.length];
    const tile = renderSnapshot(sprite, {
      frame,
      scale,
      grid: false,
      changed:
        options.showChanges && frames.length > 1
          ? diffMask(sprite, previous, frame)
          : undefined,
    });
    const left = GAP + (position % columns) * (tileWidth + GAP);
    const top =
      GAP + Math.floor(position / columns) * (LABEL_HEIGHT + tileHeight + GAP);
    const tileTop = top + LABEL_HEIGHT;
    for (let row = 0; row < tile.height; row++) {
      rgba.set(
        tile.rgba.subarray(row * tile.width * 4, (row + 1) * tile.width * 4),
        ((tileTop + row) * width + left) * 4,
      );
    }
    const label = /^F\d+$/.test(frame) ? frame : String(position + 1);
    const labelWidth = digitsWidth(label.length) * FONT_SCALE;
    const labelLeft =
      left + Math.max(0, Math.floor((tileWidth - labelWidth) / 2));
    plotDigits(label, (cellX, cellY) => {
      for (let dy = 0; dy < FONT_SCALE; dy++) {
        for (let dx = 0; dx < FONT_SCALE; dx++) {
          const x = labelLeft + cellX * FONT_SCALE + dx;
          const y = top + 2 + cellY * FONT_SCALE + dy;
          if (x < width && y < height) {
            const offset = (y * width + x) * 4;
            rgba[offset] = LABEL_COLOR[0];
            rgba[offset + 1] = LABEL_COLOR[1];
            rgba[offset + 2] = LABEL_COLOR[2];
          }
        }
      }
    });
  });

  return { width, height, rgba, scale, columns };
}

import {
  flattenFrame,
  intersectRects,
  MotifError,
  type Rect,
  type Sprite,
} from "@motif/core";
import { digitsWidth, GLYPH_HEIGHT, plotDigits } from "./digit-font";

export interface SnapshotOptions {
  frame: string;
  /** Region to render, in sprite pixels. Clipped to the canvas. Defaults to all of it. */
  rect?: Rect;
  /** Screen pixels per sprite pixel. Defaults to the largest that keeps the image near 768px. */
  scale?: number;
  /** Draw pixel grid lines and coordinate labels. Defaults to true. */
  grid?: boolean;
  /** Regions to outline, in sprite pixels. */
  highlight?: Rect[];
  /**
   * One byte per sprite pixel (width * height), non-zero where something changed. Changed
   * areas get a cyan outline, so an agent can see exactly what differs from another frame.
   */
  changed?: Uint8Array;
}

export interface Snapshot {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  /** The sprite region shown, after clipping. */
  rect: Rect;
  scale: number;
  /** Coordinate labels appear on every `labelStep`-th row and column (0 when there is no grid). */
  labelStep: number;
}

type Color = readonly [red: number, green: number, blue: number];

const TARGET_SIZE = 768;
const MAX_SCALE = 32;
const FONT_SCALE = 2;
const MIN_GRID_LINE_SCALE = 6;
const LABEL_STEPS = [
  1, 2, 4, 5, 8, 10, 16, 20, 32, 50, 64, 100, 128, 200, 256, 500,
];
const MARGIN_COLOR: Color = [24, 24, 28];
const LABEL_COLOR: Color = [235, 235, 240];
const CHECKER_LIGHT: Color = [200, 200, 200];
const CHECKER_DARK: Color = [152, 152, 152];
const GRID_COLOR: Color = [110, 110, 120];
const HIGHLIGHT_COLOR: Color = [255, 0, 220];
const CHANGED_COLOR: Color = [0, 230, 255];
const MIN_OUTLINE_SCALE = 4;

function createImage(width: number, height: number) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const blend = (x: number, y: number, color: Color, alpha: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) {
      return;
    }
    const offset = (y * width + x) * 4;
    for (let channel = 0; channel < 3; channel++) {
      rgba[offset + channel] =
        color[channel] * alpha + rgba[offset + channel] * (1 - alpha);
    }
    rgba[offset + 3] = 255;
  };
  const fill = (rect: Rect, color: Color, alpha = 1): void => {
    for (let y = rect.y; y < rect.y + rect.height; y++) {
      for (let x = rect.x; x < rect.x + rect.width; x++) {
        blend(x, y, color, alpha);
      }
    }
  };
  return { rgba, blend, fill };
}

function pickLabelStep(scale: number, labelWidth: number): number {
  const needed = Math.max(labelWidth + 6, GLYPH_HEIGHT * FONT_SCALE + 2);
  return (
    LABEL_STEPS.find((step) => step * scale >= needed) ??
    LABEL_STEPS[LABEL_STEPS.length - 1]
  );
}

/**
 * Renders a frame the way an agent needs to see it: enlarged without smoothing, transparency
 * as a checkerboard, and (with `grid`) pixel grid lines plus coordinate labels in the margins.
 */
export function renderSnapshot(
  sprite: Sprite,
  options: SnapshotOptions,
): Snapshot {
  const canvas: Rect = {
    x: 0,
    y: 0,
    width: sprite.width,
    height: sprite.height,
  };
  const rect = options.rect ? intersectRects(options.rect, canvas) : canvas;
  if (!rect) {
    throw new MotifError(
      "invalid_argument",
      `The region is outside the ${sprite.width}x${sprite.height} canvas.`,
    );
  }
  const autoScale = Math.floor(TARGET_SIZE / Math.max(rect.width, rect.height));
  const scale = Math.max(
    1,
    Math.min(MAX_SCALE, Math.floor(options.scale ?? autoScale)),
  );
  const showGrid = options.grid ?? true;

  const columnLabelWidth =
    digitsWidth(String(rect.x + rect.width - 1).length) * FONT_SCALE;
  const rowLabelWidth =
    digitsWidth(String(rect.y + rect.height - 1).length) * FONT_SCALE;
  const marginLeft = showGrid ? rowLabelWidth + 6 : 0;
  const marginTop = showGrid ? GLYPH_HEIGHT * FONT_SCALE + 6 : 0;
  const labelStep = showGrid ? pickLabelStep(scale, columnLabelWidth) : 0;

  const width = marginLeft + rect.width * scale;
  const height = marginTop + rect.height * scale;
  const image = createImage(width, height);
  image.fill({ x: 0, y: 0, width, height }, MARGIN_COLOR);

  const flat = flattenFrame(sprite, options.frame);
  const checkSize = Math.max(1, Math.floor(scale / 2));
  for (let row = 0; row < rect.height; row++) {
    for (let column = 0; column < rect.width; column++) {
      const source = ((rect.y + row) * sprite.width + rect.x + column) * 4;
      const alpha = flat[source + 3] / 255;
      const color: Color = [flat[source], flat[source + 1], flat[source + 2]];
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const x = marginLeft + column * scale + dx;
          const y = marginTop + row * scale + dy;
          if (alpha < 1) {
            // Anchored to sprite coordinates so the pattern does not shift between crops.
            const checkX = Math.floor(
              ((rect.x + column) * scale + dx) / checkSize,
            );
            const checkY = Math.floor(
              ((rect.y + row) * scale + dy) / checkSize,
            );
            image.blend(
              x,
              y,
              (checkX + checkY) % 2 === 0 ? CHECKER_LIGHT : CHECKER_DARK,
              1,
            );
          }
          if (alpha > 0) {
            image.blend(x, y, color, alpha);
          }
        }
      }
    }
  }

  if (showGrid) {
    for (let column = 0; column <= rect.width; column++) {
      const isMajor = (rect.x + column) % labelStep === 0;
      if (scale >= MIN_GRID_LINE_SCALE || (isMajor && labelStep > 1)) {
        const x = Math.min(marginLeft + column * scale, width - 1);
        image.fill(
          { x, y: marginTop, width: 1, height: rect.height * scale },
          GRID_COLOR,
          isMajor && labelStep > 1 ? 0.9 : 0.4,
        );
      }
    }
    for (let row = 0; row <= rect.height; row++) {
      const isMajor = (rect.y + row) % labelStep === 0;
      if (scale >= MIN_GRID_LINE_SCALE || (isMajor && labelStep > 1)) {
        const y = Math.min(marginTop + row * scale, height - 1);
        image.fill(
          { x: marginLeft, y, width: rect.width * scale, height: 1 },
          GRID_COLOR,
          isMajor && labelStep > 1 ? 0.9 : 0.4,
        );
      }
    }
    const drawLabel = (text: string, left: number, top: number): void => {
      plotDigits(text, (cellX, cellY) => {
        image.fill(
          {
            x: left + cellX * FONT_SCALE,
            y: top + cellY * FONT_SCALE,
            width: FONT_SCALE,
            height: FONT_SCALE,
          },
          LABEL_COLOR,
        );
      });
    };
    for (let column = 0; column < rect.width; column++) {
      const coordinate = rect.x + column;
      if (coordinate % labelStep === 0) {
        const text = String(coordinate);
        const textWidth = digitsWidth(text.length) * FONT_SCALE;
        // A label sits over the left edge of its column when one column is too narrow for it.
        const center = marginLeft + column * scale + scale / 2;
        const left =
          labelStep === 1 || scale >= textWidth + 2
            ? Math.round(center - textWidth / 2)
            : marginLeft + column * scale + 1;
        drawLabel(text, Math.min(left, width - textWidth), 3);
      }
    }
    for (let row = 0; row < rect.height; row++) {
      const coordinate = rect.y + row;
      if (coordinate % labelStep === 0) {
        const text = String(coordinate);
        const textWidth = digitsWidth(text.length) * FONT_SCALE;
        const textHeight = GLYPH_HEIGHT * FONT_SCALE;
        const top =
          scale >= textHeight
            ? Math.round(marginTop + row * scale + (scale - textHeight) / 2)
            : marginTop + row * scale + 1;
        drawLabel(
          text,
          marginLeft - 3 - textWidth,
          Math.min(top, height - textHeight),
        );
      }
    }
  }

  if (options.changed) {
    const mask = options.changed;
    if (mask.length !== sprite.width * sprite.height) {
      throw new MotifError(
        "invalid_argument",
        `The change mask has ${mask.length} entries; the sprite has ${sprite.width * sprite.height} pixels.`,
      );
    }
    const isChanged = (x: number, y: number): boolean =>
      x >= rect.x &&
      y >= rect.y &&
      x < rect.x + rect.width &&
      y < rect.y + rect.height &&
      mask[y * sprite.width + x] !== 0;
    const thickness = Math.max(1, Math.floor(scale / 8));
    for (let row = 0; row < rect.height; row++) {
      for (let column = 0; column < rect.width; column++) {
        const x = rect.x + column;
        const y = rect.y + row;
        if (!isChanged(x, y)) {
          continue;
        }
        const left = marginLeft + column * scale;
        const top = marginTop + row * scale;
        if (scale < MIN_OUTLINE_SCALE) {
          image.fill(
            { x: left, y: top, width: scale, height: scale },
            CHANGED_COLOR,
            0.6,
          );
          continue;
        }
        // Only the edges a changed region shares with unchanged pixels, so a region reads as one shape.
        if (!isChanged(x, y - 1)) {
          image.fill(
            { x: left, y: top, width: scale, height: thickness },
            CHANGED_COLOR,
          );
        }
        if (!isChanged(x, y + 1)) {
          image.fill(
            {
              x: left,
              y: top + scale - thickness,
              width: scale,
              height: thickness,
            },
            CHANGED_COLOR,
          );
        }
        if (!isChanged(x - 1, y)) {
          image.fill(
            { x: left, y: top, width: thickness, height: scale },
            CHANGED_COLOR,
          );
        }
        if (!isChanged(x + 1, y)) {
          image.fill(
            {
              x: left + scale - thickness,
              y: top,
              width: thickness,
              height: scale,
            },
            CHANGED_COLOR,
          );
        }
      }
    }
  }

  for (const highlight of options.highlight ?? []) {
    const visible = intersectRects(highlight, rect);
    if (!visible) {
      continue;
    }
    const left = marginLeft + (visible.x - rect.x) * scale;
    const top = marginTop + (visible.y - rect.y) * scale;
    const boxWidth = visible.width * scale;
    const boxHeight = visible.height * scale;
    const thickness = Math.max(1, Math.min(3, Math.floor(scale / 4)));
    image.fill(
      { x: left, y: top, width: boxWidth, height: thickness },
      HIGHLIGHT_COLOR,
    );
    image.fill(
      {
        x: left,
        y: top + boxHeight - thickness,
        width: boxWidth,
        height: thickness,
      },
      HIGHLIGHT_COLOR,
    );
    image.fill(
      { x: left, y: top, width: thickness, height: boxHeight },
      HIGHLIGHT_COLOR,
    );
    image.fill(
      {
        x: left + boxWidth - thickness,
        y: top,
        width: thickness,
        height: boxHeight,
      },
      HIGHLIGHT_COLOR,
    );
  }

  return { width, height, rgba: image.rgba, rect, scale, labelStep };
}

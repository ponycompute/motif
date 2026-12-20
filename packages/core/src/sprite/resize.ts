import { MotifError } from "../errors";
import type { PixelData } from "./color-mode";
import { MAX_SPRITE_SIZE } from "./sprite";

/** Where the old canvas sits inside the resized one. */
export const CANVAS_ANCHORS = [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
] as const;

export type CanvasAnchor = (typeof CANVAS_ANCHORS)[number];

export interface CanvasSize {
  width: number;
  height: number;
}

export function requireCanvasSize(opType: string, size: CanvasSize): void {
  for (const [name, value] of [
    ["width", size.width],
    ["height", size.height],
  ] as const) {
    if (!Number.isInteger(value) || value < 1 || value > MAX_SPRITE_SIZE) {
      throw new MotifError(
        "invalid_argument",
        `${opType}: ${name} must be an integer from 1 to ${MAX_SPRITE_SIZE}; got ${value}.`,
      );
    }
  }
}

/**
 * Where the old canvas's top-left corner lands in the new one. Centring rounds towards the
 * top-left, as Aseprite does.
 */
export function anchorOffset(
  anchor: CanvasAnchor,
  from: CanvasSize,
  to: CanvasSize,
): { x: number; y: number } {
  const dx = to.width - from.width;
  const dy = to.height - from.height;
  const x = anchor.endsWith("left")
    ? 0
    : anchor.endsWith("right")
      ? dx
      : Math.trunc(dx / 2);
  const y = anchor.startsWith("top")
    ? 0
    : anchor.startsWith("bottom")
      ? dy
      : Math.trunc(dy / 2);
  return { x, y };
}

/** A cel's pixels on a canvas of another size, moved by `offset` and cut to fit. */
export function resizePixels(
  pixels: PixelData,
  from: CanvasSize,
  to: CanvasSize,
  offset: { x: number; y: number },
): PixelData {
  const output =
    pixels instanceof Uint32Array
      ? new Uint32Array(to.width * to.height)
      : new Uint8Array(to.width * to.height);
  const left = Math.max(0, offset.x);
  const right = Math.min(to.width, from.width + offset.x);
  if (right <= left) {
    return output;
  }
  for (let y = 0; y < from.height; y++) {
    const targetY = y + offset.y;
    if (targetY < 0 || targetY >= to.height) {
      continue;
    }
    const sourceStart = y * from.width + (left - offset.x);
    output.set(
      pixels.subarray(sourceStart, sourceStart + (right - left)),
      targetY * to.width + left,
    );
  }
  return output;
}

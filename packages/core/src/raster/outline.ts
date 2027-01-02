import { type Clip, isInClip } from "../geometry/clip";
import type { Point } from "../geometry/rect";
import type { PixelData } from "../sprite/color-mode";

/** Where an outline goes: on the empty pixels around a shape, or on the shape's own edge. */
export type OutlinePlacement = "outside" | "inside";

export interface OutlineOptions {
  placement: OutlinePlacement;
  /** Also where a pixel only touches diagonally, which makes corners square and lines thicker. */
  corners?: boolean;
  /** Which drawn pixels get an outline; an outside one lands next to them, so maybe past it. */
  region?: Clip;
}

const SIDES = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
] as const;
const SIDES_AND_CORNERS = [
  ...SIDES,
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

/**
 * The pixels of a one-pixel outline around what is drawn on a canvas `width` by `height`.
 * Past the canvas edge counts as empty, so a shape cut off there is outlined inside too.
 */
export function outlinePoints(
  pixels: PixelData,
  width: number,
  height: number,
  { placement, corners = false, region }: OutlineOptions,
): Point[] {
  const neighbours = corners ? SIDES_AND_CORNERS : SIDES;
  const isDrawn = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height && pixels[y * width + x] !== 0;
  const isOutlined = (x: number, y: number): boolean =>
    isDrawn(x, y) && (!region || isInClip(region, x, y));
  const points: Point[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const onOutline =
        placement === "outside"
          ? !isDrawn(x, y) &&
            neighbours.some(([dx, dy]) => isOutlined(x + dx, y + dy))
          : isOutlined(x, y) &&
            neighbours.some(([dx, dy]) => !isDrawn(x + dx, y + dy));
      if (onOutline) {
        points.push({ x, y });
      }
    }
  }
  return points;
}

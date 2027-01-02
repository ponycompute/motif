import {
  blankLike,
  type CelTarget,
  celKey,
  type PixelData,
  type PixelGrid,
  type PixelWrite,
  type Point,
  type Rect,
  type RotateScaleOptions,
  rotateScaleGrid,
  type Sprite,
} from "@motif/core";
import type { Selection } from "./mask";

/**
 * Pixels lifted off a cel, or pasted, that hang over the canvas until they are placed.
 * Nothing reaches the document until `floatingWrites` is committed as one edit.
 */
export interface Floating {
  target: CelTarget;
  grid: PixelGrid;
  /** Where the top-left of `grid` sits on the canvas; it may hang off the edges. */
  x: number;
  y: number;
  /** The region the pixels were cut from, cleared when they are placed. Null for a copy or a paste. */
  source: Rect | null;
  /** The history label for placing it. */
  label: string;
  /** Lasso and wand selections: which grid pixels are part of it (1), row-major. */
  mask?: Uint8Array | null;
  /** The same over `source`: only those pixels are cleared when it is placed. */
  sourceMask?: Uint8Array | null;
  /**
   * With several frames selected, the same region lifted from each of the other cels. They
   * move and turn with this one; only `grid` is shown.
   */
  others?: { target: CelTarget; grid: PixelGrid }[];
}

/** A cel edits go to, with the pixels it holds. */
export interface EditedCel {
  target: CelTarget;
  pixels: PixelData;
}

export type Transform =
  | "flip_horizontal"
  | "flip_vertical"
  | "rotate_cw"
  | "rotate_ccw";

export const TRANSFORM_LABELS: Record<Transform, string> = {
  flip_horizontal: "Flip horizontally",
  flip_vertical: "Flip vertically",
  rotate_cw: "Rotate 90° clockwise",
  rotate_ccw: "Rotate 90° counter-clockwise",
};

/** The pixels of `rect` in a cel `width` wide, as a grid. */
export function liftGrid(
  pixels: PixelData,
  width: number,
  rect: Rect,
): PixelGrid {
  const grid = blankLike(pixels, rect.width * rect.height);
  for (let row = 0; row < rect.height; row++) {
    const start = (rect.y + row) * width + rect.x;
    grid.set(pixels.subarray(start, start + rect.width), row * rect.width);
  }
  return { width: rect.width, height: rect.height, pixels: grid };
}

/** Lifts a selection's pixels: outside its mask they come up transparent. */
export function liftSelection(
  pixels: PixelData,
  width: number,
  selection: Selection,
): PixelGrid {
  const grid = liftGrid(pixels, width, selection.rect);
  const { mask } = selection;
  if (mask) {
    for (let index = 0; index < grid.pixels.length; index++) {
      if (!mask[index]) {
        grid.pixels[index] = 0;
      }
    }
  }
  return grid;
}

/**
 * Floating pixels picked up from a selection on one or more cels, the first being the one
 * shown; with `copy` the originals stay put.
 */
export function liftFloating(
  [shown, ...others]: readonly [EditedCel, ...EditedCel[]],
  width: number,
  selection: Selection,
  copy: boolean,
  label = copy ? "Copy selection" : "Move selection",
): Floating {
  return {
    target: shown.target,
    grid: liftSelection(shown.pixels, width, selection),
    x: selection.rect.x,
    y: selection.rect.y,
    source: copy ? null : selection.rect,
    label,
    mask: selection.mask,
    sourceMask: copy ? null : selection.mask,
    others: others.map(({ target, pixels }) => ({
      target,
      grid: liftSelection(pixels, width, selection),
    })),
  };
}

/** Changes the pixels lifted from every cel in the same way. */
export function mapGrids(
  floating: Floating,
  change: (grid: PixelGrid) => PixelGrid,
): Pick<Floating, "grid" | "others"> {
  return {
    grid: change(floating.grid),
    others: floating.others?.map(({ target, grid }) => ({
      target,
      grid: change(grid),
    })),
  };
}

/** Every cel the floating pixels will be placed on. */
export function floatingTargets(floating: Floating): CelTarget[] {
  return [
    floating.target,
    ...(floating.others ?? []).map(({ target }) => target),
  ];
}

/** Where floating pixels cover the canvas, as a selection. */
export function floatingSelection(
  floating: Floating,
  width: number,
  height: number,
): Selection | null {
  const bounds = floatingBounds(floating);
  const rect = clipToCanvas(bounds, width, height);
  if (!rect) {
    return null;
  }
  const { mask } = floating;
  if (!mask) {
    return { rect, mask: null };
  }
  const cropped = new Uint8Array(rect.width * rect.height);
  for (let row = 0; row < rect.height; row++) {
    for (let column = 0; column < rect.width; column++) {
      cropped[row * rect.width + column] =
        mask[
          (rect.y - bounds.y + row) * bounds.width + rect.x - bounds.x + column
        ];
    }
  }
  return { rect, mask: cropped };
}

export function isGridEmpty(grid: PixelGrid): boolean {
  return grid.pixels.every((color) => color === 0);
}

export function transformGrid(
  grid: PixelGrid,
  transform: Transform,
): PixelGrid {
  const { width, height, pixels } = grid;
  const rotated = transform === "rotate_cw" || transform === "rotate_ccw";
  const outWidth = rotated ? height : width;
  const outHeight = rotated ? width : height;
  const out = blankLike(pixels, pixels.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let nx: number;
      let ny: number;
      switch (transform) {
        case "flip_horizontal":
          nx = width - 1 - x;
          ny = y;
          break;
        case "flip_vertical":
          nx = x;
          ny = height - 1 - y;
          break;
        case "rotate_cw":
          nx = height - 1 - y;
          ny = x;
          break;
        case "rotate_ccw":
          nx = y;
          ny = width - 1 - x;
          break;
      }
      out[ny * outWidth + nx] = pixels[y * width + x];
    }
  }
  return { width: outWidth, height: outHeight, pixels: out };
}

/** Transforms floating pixels in place on the canvas: a rotation turns about the same centre. */
export function transformFloating(
  floating: Floating,
  transform: Transform,
): Floating {
  const { grid, others } = mapGrids(floating, (each) =>
    transformGrid(each, transform),
  );
  const mask =
    floating.mask &&
    (transformGrid({ ...floating.grid, pixels: floating.mask }, transform)
      .pixels as Uint8Array);
  return {
    ...floating,
    grid,
    others,
    mask,
    x: floating.x + Math.floor((floating.grid.width - grid.width) / 2),
    y: floating.y + Math.floor((floating.grid.height - grid.height) / 2),
  };
}

export function floatingBounds(floating: Floating): Rect {
  return {
    x: floating.x,
    y: floating.y,
    width: floating.grid.width,
    height: floating.grid.height,
  };
}

/** The part of `rect` that lies on a canvas of this size, or null when none does. */
export function clipToCanvas(
  rect: Rect,
  width: number,
  height: number,
): Rect | null {
  const x = Math.max(0, rect.x);
  const y = Math.max(0, rect.y);
  const right = Math.min(width, rect.x + rect.width);
  const bottom = Math.min(height, rect.y + rect.height);
  return right > x && bottom > y
    ? { x, y, width: right - x, height: bottom - y }
    : null;
}

export function containsPoint(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.x &&
    point.y >= rect.y &&
    point.x < rect.x + rect.width &&
    point.y < rect.y + rect.height
  );
}

/**
 * The pixel writes that place `floating` on a cel holding `pixels`: the source region is
 * cleared, then the floating pixels land on top. Transparent floating pixels leave what is
 * under them. Writes that would not change a pixel are left out.
 */
export function floatingWrites(
  floating: Floating,
  pixels: PixelData,
  width: number,
  height: number,
): PixelWrite[] {
  const next = new Map<number, number>();
  const source =
    floating.source && clipToCanvas(floating.source, width, height);
  if (source && floating.source) {
    const { x: left, y: top, width: across } = floating.source;
    const { sourceMask } = floating;
    for (let y = source.y; y < source.y + source.height; y++) {
      for (let x = source.x; x < source.x + source.width; x++) {
        if (!sourceMask || sourceMask[(y - top) * across + x - left]) {
          next.set(y * width + x, 0);
        }
      }
    }
  }
  const { grid } = floating;
  for (let row = 0; row < grid.height; row++) {
    const y = floating.y + row;
    if (y < 0 || y >= height) {
      continue;
    }
    for (let column = 0; column < grid.width; column++) {
      const x = floating.x + column;
      const color = grid.pixels[row * grid.width + column];
      if (color !== 0 && x >= 0 && x < width) {
        next.set(y * width + x, color);
      }
    }
  }
  const writes: PixelWrite[] = [];
  for (const [index, color] of next) {
    if (pixels[index] !== color) {
      writes.push({ x: index % width, y: Math.floor(index / width), color });
    }
  }
  return writes;
}

/** `floatingWrites` for every cel the floating pixels go to; a cel deleted meanwhile is left out. */
export function floatingStrokes(
  floating: Floating,
  sprite: Sprite,
): { target: CelTarget; pixels: PixelWrite[] }[] {
  const { target, grid, others = [] } = floating;
  return [{ target, grid }, ...others].flatMap((placed) => {
    const cel = sprite.cels.get(celKey(placed.target));
    return cel
      ? [
          {
            target: placed.target,
            pixels: floatingWrites(
              { ...floating, grid: placed.grid },
              cel.pixels,
              sprite.width,
              sprite.height,
            ),
          },
        ]
      : [];
  });
}

/**
 * Writes that erase every pixel of `rect`, or only those in its `mask`, leaving out pixels
 * already transparent.
 */
export function clearWrites(
  pixels: PixelData,
  width: number,
  rect: Rect,
  mask: Uint8Array | null = null,
): PixelWrite[] {
  const writes: PixelWrite[] = [];
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const inMask = !mask || mask[(y - rect.y) * rect.width + x - rect.x];
      if (inMask && pixels[y * width + x] !== 0) {
        writes.push({ x, y, color: 0 });
      }
    }
  }
  return writes;
}

/**
 * Floating pixels turned by any angle and scaled about their centre. Always start from
 * the pixels as they were picked up, so repeated changes do not wear the art down.
 */
export function rotateScaleFloating(
  base: Floating,
  options: RotateScaleOptions,
): Floating {
  const { grid, offset } = rotateScaleGrid(base.grid, options);
  const mask =
    base.mask &&
    (rotateScaleGrid({ ...base.grid, pixels: base.mask }, options).grid
      .pixels as Uint8Array);
  return {
    ...base,
    grid,
    others: base.others?.map((other) => ({
      target: other.target,
      grid: rotateScaleGrid(other.grid, options).grid,
    })),
    mask,
    x: base.x + offset.x,
    y: base.y + offset.y,
  };
}

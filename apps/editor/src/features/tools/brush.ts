import { type Point, type Rect, rasterEllipse, rasterRect } from "@motif/core";
import type { DitherLevel } from "./ink";

export type BrushShape = "square" | "circle";

/** Simple paints the colour; shade steps each pixel along the palette from primary to secondary. */
export type Ink = "simple" | "shade";

export const MIN_BRUSH_SIZE = 1;
export const MAX_BRUSH_SIZE = 32;

/** How strokes are drawn: the brush, and the extras that change where pixels land. */
export interface BrushOptions {
  size: number;
  shape: BrushShape;
  /** Freehand strokes drop the corner pixel of every L-shaped step. Only at size 1. */
  pixelPerfect: boolean;
  /** Rectangles and ellipses are painted solid instead of as outlines. */
  filled: boolean;
  /** Mirrors every stroke across the canvas's vertical centre line (left and right). */
  mirrorX: boolean;
  /** Mirrors every stroke across the canvas's horizontal centre line (top and bottom). */
  mirrorY: boolean;
  ink: Ink;
  /** Paints the colour in an ordered pattern, the secondary colour in the gaps. */
  dither: DitherLevel;
}

export const DEFAULT_BRUSH: BrushOptions = {
  size: 1,
  shape: "square",
  pixelPerfect: false,
  filled: false,
  mirrorX: false,
  mirrorY: false,
  ink: "simple",
  dither: "none",
};

export function clampBrushSize(size: number): number {
  if (!Number.isFinite(size)) {
    return MIN_BRUSH_SIZE;
  }
  return Math.max(MIN_BRUSH_SIZE, Math.min(MAX_BRUSH_SIZE, Math.round(size)));
}

/**
 * The offsets a brush covers around the pixel under the pointer. An even size has no middle
 * pixel, so the pointer sits just below and right of the brush's centre.
 */
export function brushFootprint(size: number, shape: BrushShape): Point[] {
  const side = clampBrushSize(size);
  const start = -Math.floor(side / 2);
  const rect: Rect = { x: 0, y: 0, width: side, height: side };
  const offsets: Point[] = [];
  const plot = (x: number, y: number): void => {
    offsets.push({ x: x + start, y: y + start });
  };
  if (shape === "circle" && side > 2) {
    rasterEllipse(rect, true, plot);
  } else {
    rasterRect(rect, true, plot);
  }
  return offsets;
}

/** Every point the brush covers along `points`, each once. */
export function stampBrush(
  points: readonly Point[],
  footprint: readonly Point[],
): Point[] {
  if (footprint.length === 1 && footprint[0].x === 0 && footprint[0].y === 0) {
    return dedupe(points);
  }
  const out: Point[] = [];
  const seen = new Set<string>();
  for (const point of points) {
    for (const offset of footprint) {
      const x = point.x + offset.x;
      const y = point.y + offset.y;
      const key = `${x},${y}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ x, y });
      }
    }
  }
  return out;
}

function dedupe(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  const seen = new Set<string>();
  for (const point of points) {
    const key = `${point.x},${point.y}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(point);
    }
  }
  return out;
}

/** Appends `points` to a freehand path, skipping a point that repeats the one before it. */
export function extendPath(path: Point[], points: readonly Point[]): void {
  for (const point of points) {
    const last = path[path.length - 1];
    if (!last || last.x !== point.x || last.y !== point.y) {
      path.push(point);
    }
  }
}

/**
 * Removes the corner pixel wherever a path steps sideways and then up or down (or the other
 * way round), so a freehand line stays one pixel thin with no doubled corners.
 */
export function pixelPerfect(path: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const point of path) {
    out.push(point);
    while (out.length >= 3) {
      const a = out[out.length - 3];
      const b = out[out.length - 2];
      const c = out[out.length - 1];
      const corner =
        (a.x === b.x || a.y === b.y) &&
        (b.x === c.x || b.y === c.y) &&
        Math.abs(a.x - c.x) === 1 &&
        Math.abs(a.y - c.y) === 1;
      if (!corner) {
        break;
      }
      out.splice(out.length - 2, 1);
    }
  }
  return out;
}

/** The points plus their reflections across the canvas centre lines that are switched on. */
export function mirrorPoints(
  points: readonly Point[],
  width: number,
  height: number,
  mirror: { x: boolean; y: boolean },
): Point[] {
  if (!mirror.x && !mirror.y) {
    return points.slice();
  }
  const out: Point[] = [];
  for (const point of points) {
    out.push(point);
    const flippedX = width - 1 - point.x;
    const flippedY = height - 1 - point.y;
    if (mirror.x) {
      out.push({ x: flippedX, y: point.y });
    }
    if (mirror.y) {
      out.push({ x: point.x, y: flippedY });
    }
    if (mirror.x && mirror.y) {
      out.push({ x: flippedX, y: flippedY });
    }
  }
  return dedupe(out);
}

/** Moves `end` so the box from `start` to it is square, for Shift-drags of shapes. */
export function constrainSquare(start: Point, end: Point): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return {
    x: start.x + (dx < 0 ? -side : side),
    y: start.y + (dy < 0 ? -side : side),
  };
}

export function rectBetween(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x) + 1,
    height: Math.abs(a.y - b.y) + 1,
  };
}

/** The pixels of a rectangle or an ellipse with corners `a` and `b`. */
export function shapePoints(
  kind: "rect" | "ellipse",
  a: Point,
  b: Point,
  filled: boolean,
): Point[] {
  const points: Point[] = [];
  const plot = (x: number, y: number): void => {
    points.push({ x, y });
  };
  const rect = rectBetween(a, b);
  if (kind === "rect") {
    rasterRect(rect, filled, plot);
  } else {
    rasterEllipse(rect, filled, plot);
  }
  return points;
}

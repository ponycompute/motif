import {
  floodFill,
  type PixelData,
  type Point,
  type Rect,
  rasterLine,
} from "@motif/core";

/**
 * A selection: its bounding box, and for a lasso or magic-wand selection a mask over that
 * box (1 = selected, row-major, rect.width * rect.height). No mask means the whole box.
 */
export interface Selection {
  rect: Rect;
  mask: Uint8Array | null;
}

export function isSelected(selection: Selection, point: Point): boolean {
  const { rect, mask } = selection;
  const column = point.x - rect.x;
  const row = point.y - rect.y;
  if (column < 0 || row < 0 || column >= rect.width || row >= rect.height) {
    return false;
  }
  return mask === null || mask[row * rect.width + column] === 1;
}

/** The selection holding exactly these canvas pixels (indices into a canvas `width` wide), or null. */
export function selectionFromPixels(
  selected: Uint8Array,
  width: number,
  height: number,
): Selection | null {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let index = 0; index < selected.length; index++) {
    if (selected[index]) {
      const x = index % width;
      const y = (index - x) / width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) {
    return null;
  }
  const rect = {
    x: left,
    y: top,
    width: right - left + 1,
    height: bottom - top + 1,
  };
  const mask = new Uint8Array(rect.width * rect.height);
  let full = true;
  for (let row = 0; row < rect.height; row++) {
    for (let column = 0; column < rect.width; column++) {
      const on = selected[(top + row) * width + left + column] ? 1 : 0;
      mask[row * rect.width + column] = on;
      full &&= on === 1;
    }
  }
  return { rect, mask: full ? null : mask };
}

/** The selection as a canvas-sized array of 0 and 1. */
export function selectionPixels(
  selection: Selection,
  width: number,
  height: number,
): Uint8Array {
  const selected = new Uint8Array(width * height);
  const { rect } = selection;
  for (let row = 0; row < rect.height; row++) {
    for (let column = 0; column < rect.width; column++) {
      const x = rect.x + column;
      const y = rect.y + row;
      if (
        x >= 0 &&
        y >= 0 &&
        x < width &&
        y < height &&
        isSelected(selection, { x, y })
      ) {
        selected[y * width + x] = 1;
      }
    }
  }
  return selected;
}

/** Both selections together, for Shift-adding to a selection. */
export function unionSelections(
  a: Selection | null,
  b: Selection | null,
  width: number,
  height: number,
): Selection | null {
  if (!a || !b) {
    return a ?? b;
  }
  const merged = selectionPixels(a, width, height);
  const added = selectionPixels(b, width, height);
  for (let index = 0; index < merged.length; index++) {
    merged[index] |= added[index];
  }
  return selectionFromPixels(merged, width, height);
}

/** What is left of `a` without `b`, or null when nothing is, for Shift-Alt-selecting. */
export function subtractSelections(
  a: Selection | null,
  b: Selection | null,
  width: number,
  height: number,
): Selection | null {
  if (!a || !b) {
    return a;
  }
  const left = selectionPixels(a, width, height);
  const removed = selectionPixels(b, width, height);
  for (let index = 0; index < left.length; index++) {
    if (removed[index]) {
      left[index] = 0;
    }
  }
  return selectionFromPixels(left, width, height);
}

/** Everything on the canvas that is not selected; with nothing selected, the whole canvas. */
export function invertSelection(
  selection: Selection | null,
  width: number,
  height: number,
): Selection | null {
  const canvas = { rect: { x: 0, y: 0, width, height }, mask: null };
  return subtractSelections(canvas, selection, width, height);
}

/** Everything inside a freehand loop through `points`, the outline included. */
export function lassoSelection(
  points: readonly Point[],
  width: number,
  height: number,
): Selection | null {
  if (points.length === 0) {
    return null;
  }
  const selected = new Uint8Array(width * height);
  const mark = (x: number, y: number): void => {
    if (x >= 0 && y >= 0 && x < width && y < height) {
      selected[y * width + x] = 1;
    }
  };
  for (let index = 0; index < points.length; index++) {
    const from = points[index];
    const to = points[(index + 1) % points.length];
    rasterLine(from, to, mark);
  }
  // A pixel is inside when its centre is, by the even-odd rule.
  for (let y = 0; y < height; y++) {
    const cy = y + 0.5;
    const crossings: number[] = [];
    for (let index = 0; index < points.length; index++) {
      const a = points[index];
      const b = points[(index + 1) % points.length];
      const ay = a.y + 0.5;
      const by = b.y + 0.5;
      if (ay <= cy !== by <= cy) {
        crossings.push(a.x + 0.5 + ((cy - ay) / (by - ay)) * (b.x - a.x));
      }
    }
    crossings.sort((p, q) => p - q);
    for (let pair = 0; pair + 1 < crossings.length; pair += 2) {
      const from = Math.max(0, Math.ceil(crossings[pair] - 0.5));
      const to = Math.min(width - 1, Math.floor(crossings[pair + 1] - 0.5));
      for (let x = from; x <= to; x++) {
        selected[y * width + x] = 1;
      }
    }
  }
  return selectionFromPixels(selected, width, height);
}

/** The area of one colour around `at` on a cel: what the magic wand picks. */
export function wandSelection(
  pixels: PixelData,
  width: number,
  height: number,
  at: Point,
): Selection | null {
  const selected = new Uint8Array(width * height);
  floodFill(pixels, width, height, at, (x, y) => {
    selected[y * width + x] = 1;
  });
  return selectionFromPixels(selected, width, height);
}

/** An SVG path, in canvas pixels, along every edge between selected and unselected pixels. */
export function selectionOutline(selection: Selection): string {
  const { rect } = selection;
  const inside = (column: number, row: number): boolean =>
    isSelected(selection, { x: rect.x + column, y: rect.y + row });
  const parts: string[] = [];
  for (let row = 0; row < rect.height; row++) {
    for (let column = 0; column < rect.width; column++) {
      if (!inside(column, row)) {
        continue;
      }
      const x = rect.x + column;
      const y = rect.y + row;
      if (!inside(column, row - 1)) parts.push(`M${x} ${y}h1`);
      if (!inside(column, row + 1)) parts.push(`M${x} ${y + 1}h1`);
      if (!inside(column - 1, row)) parts.push(`M${x} ${y}v1`);
      if (!inside(column + 1, row)) parts.push(`M${x + 1} ${y}v1`);
    }
  }
  return parts.join("");
}

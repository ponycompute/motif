import { type Point, rasterLine } from "@motif/core";

/** Every pixel on the straight line between two points, both ends included. */
export function linePoints(from: Point, to: Point): Point[] {
  const points: Point[] = [];
  rasterLine(from, to, (x, y) => points.push({ x, y }));
  return points;
}

/** The outline of the rectangle with corners `a` and `b`, each pixel once. */
export function rectOutlinePoints(a: Point, b: Point): Point[] {
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  const points: Point[] = [];
  for (let x = left; x <= right; x++) {
    points.push({ x, y: top });
    if (bottom !== top) {
      points.push({ x, y: bottom });
    }
  }
  for (let y = top + 1; y < bottom; y++) {
    points.push({ x: left, y });
    if (right !== left) {
      points.push({ x: right, y });
    }
  }
  return points;
}

export function insideCanvas(
  point: Point,
  width: number,
  height: number,
): boolean {
  return point.x >= 0 && point.y >= 0 && point.x < width && point.y < height;
}

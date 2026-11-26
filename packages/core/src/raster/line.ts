import type { Point } from "../geometry/rect";
import type { Plot } from "./plot";

/** Bresenham line, both endpoints included. */
export function rasterLine(from: Point, to: Point, plot: Plot): void {
  const dx = Math.abs(to.x - from.x);
  const dy = -Math.abs(to.y - from.y);
  const stepX = from.x < to.x ? 1 : -1;
  const stepY = from.y < to.y ? 1 : -1;
  let error = dx + dy;
  let x = from.x;
  let y = from.y;
  for (;;) {
    plot(x, y);
    if (x === to.x && y === to.y) {
      return;
    }
    const doubled = 2 * error;
    if (doubled >= dy) {
      error += dy;
      x += stepX;
    }
    if (doubled <= dx) {
      error += dx;
      y += stepY;
    }
  }
}

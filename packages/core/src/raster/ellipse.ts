import type { Rect } from "../geometry/rect";
import type { Plot } from "./plot";

/**
 * Ellipse inscribed in `rect`. A pixel belongs to it when its centre lies inside the
 * ellipse, which keeps even and odd sizes symmetric. The outline is the inside pixels
 * that touch an outside pixel on one of their four sides.
 */
export function rasterEllipse(rect: Rect, filled: boolean, plot: Plot): void {
  const radiusX = rect.width / 2;
  const radiusY = rect.height / 2;
  const isInside = (column: number, row: number): boolean => {
    if (column < 0 || row < 0 || column >= rect.width || row >= rect.height) {
      return false;
    }
    const normalizedX = (column + 0.5 - radiusX) / radiusX;
    const normalizedY = (row + 0.5 - radiusY) / radiusY;
    return normalizedX * normalizedX + normalizedY * normalizedY <= 1;
  };
  for (let row = 0; row < rect.height; row++) {
    for (let column = 0; column < rect.width; column++) {
      if (!isInside(column, row)) {
        continue;
      }
      const isOutline =
        !isInside(column - 1, row) ||
        !isInside(column + 1, row) ||
        !isInside(column, row - 1) ||
        !isInside(column, row + 1);
      if (filled || isOutline) {
        plot(rect.x + column, rect.y + row);
      }
    }
  }
}

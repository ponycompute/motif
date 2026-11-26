import type { Rect } from "../geometry/rect";
import type { Plot } from "./plot";

export function rasterRect(rect: Rect, filled: boolean, plot: Plot): void {
  const right = rect.x + rect.width - 1;
  const bottom = rect.y + rect.height - 1;
  for (let y = rect.y; y <= bottom; y++) {
    const isEdgeRow = y === rect.y || y === bottom;
    if (filled || isEdgeRow) {
      for (let x = rect.x; x <= right; x++) {
        plot(x, y);
      }
    } else {
      plot(rect.x, y);
      if (right !== rect.x) {
        plot(right, y);
      }
    }
  }
}

import type { Point } from "../geometry/rect";
import type { Plot } from "./plot";

/**
 * Plots every pixel 4-connected to `start` that has the same palette index as `start`.
 * The region is decided from the indices as they were when the fill began, so `plot`
 * may write to `pixels` while the fill runs.
 */
export function floodFill(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  start: Point,
  plot: Plot,
): void {
  if (start.x < 0 || start.y < 0 || start.x >= width || start.y >= height) {
    return;
  }
  const startIndex = start.y * width + start.x;
  const regionColor = pixels[startIndex];
  const queued = new Uint8Array(width * height);
  const stack = [startIndex];
  queued[startIndex] = 1;
  const visit = (index: number): void => {
    if (queued[index] === 0 && pixels[index] === regionColor) {
      queued[index] = 1;
      stack.push(index);
    }
  };
  for (let index = stack.pop(); index !== undefined; index = stack.pop()) {
    const x = index % width;
    const y = (index - x) / width;
    // Neighbours are tested before this pixel is plotted, while it still has the region colour.
    if (x > 0) visit(index - 1);
    if (x < width - 1) visit(index + 1);
    if (y > 0) visit(index - width);
    if (y < height - 1) visit(index + width);
    plot(x, y);
  }
}

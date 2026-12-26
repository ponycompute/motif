import type { RgbaImage } from "@motif/codecs";
import { random } from "./scene";

/**
 * Draws art the way an image generator does: a cell size that is not a whole number, edges
 * that wobble, and noise on every pixel.
 */
export function looksGenerated(art: RgbaImage, scale: number): RgbaImage {
  const next = random(5);
  const lines = (count: number): number[] =>
    Array.from(
      { length: count + 1 },
      (_, index) => index * scale + (next() - 0.5) * 0.3 * scale,
    );
  const lineX = lines(art.width);
  const lineY = lines(art.height);
  const cell = (at: number[], position: number): number => {
    const index = at.findIndex((line) => line > position) - 1;
    return index < 0 ? at.length - 2 : index;
  };
  const width = Math.round(art.width * scale);
  const height = Math.round(art.height * scale);
  const rgba = new Uint8Array(width * height * 4);
  const columns = Array.from({ length: width }, (_, x) => cell(lineX, x + 0.5));
  for (let y = 0; y < height; y++) {
    const row = cell(lineY, y + 0.5);
    for (let x = 0; x < width; x++) {
      const from = (row * art.width + columns[x]) * 4;
      const to = (y * width + x) * 4;
      // See-through parts come out as a flat background, as generators paint them.
      const clear = art.rgba[from + 3] === 0;
      for (let part = 0; part < 3; part++) {
        const value = clear ? 238 : art.rgba[from + part];
        rgba[to + part] = Math.max(
          0,
          Math.min(255, value + (next() - 0.5) * 26),
        );
      }
      rgba[to + 3] = 255;
    }
  }
  return { width, height, rgba };
}

/** Synthetic pixel art and generator-like renderings of it, for the restore tests. */
import type { RgbaImage } from "./restore-grid";

export const PALETTE: [number, number, number][] = [
  [20, 24, 46],
  [190, 40, 52],
  [240, 200, 80],
  [60, 140, 220],
  [90, 180, 90],
  [245, 245, 240],
];

/** A deterministic pseudo-random sequence, so failures reproduce. */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Pixel art of blobs and runs, so neighbouring pixels often share a colour as real art does. */
export function makeArt(
  width: number,
  height: number,
  seed: number,
): RgbaImage {
  const next = random(seed);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const left = x > 0 ? offset - 4 : -1;
      const up = y > 0 ? offset - width * 4 : -1;
      const roll = next();
      let source = -1;
      if (roll < 0.35 && left >= 0) source = left;
      else if (roll < 0.6 && up >= 0) source = up;
      if (source >= 0) {
        rgba.set(rgba.subarray(source, source + 4), offset);
      } else if (next() < 0.15) {
        // transparent
      } else {
        const [r, g, b] = PALETTE[Math.floor(next() * PALETTE.length)];
        rgba.set([r, g, b, 255], offset);
      }
    }
  }
  return { width, height, rgba };
}

/**
 * Draws art the way a generator would: `scale` screen pixels per art pixel (not a whole number),
 * shifted by `offset`, with every line wobbling a little and noise on every pixel.
 */
export function render(
  art: RgbaImage,
  scale: number,
  offset: number,
  seed: number,
  noise = 10,
  wobble = 0.15,
): RgbaImage {
  const next = random(seed);
  const width = Math.round(art.width * scale + offset * 2);
  const height = Math.round(art.height * scale + offset * 2);
  const wobbleX = Array.from(
    { length: art.width + 1 },
    () => (next() - 0.5) * 2 * wobble * scale,
  );
  const wobbleY = Array.from(
    { length: art.height + 1 },
    () => (next() - 0.5) * 2 * wobble * scale,
  );
  const lineX = wobbleX.map((w, index) => offset + index * scale + w);
  const lineY = wobbleY.map((w, index) => offset + index * scale + w);
  const find = (lines: number[], position: number) => {
    for (let index = 0; index < lines.length - 1; index++) {
      if (position < lines[index + 1]) return position < lines[0] ? -1 : index;
    }
    return -1;
  };
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const artY = find(lineY, y + 0.5);
    for (let x = 0; x < width; x++) {
      const artX = find(lineX, x + 0.5);
      const target = (y * width + x) * 4;
      if (artX < 0 || artY < 0) {
        continue;
      }
      const source = (artY * art.width + artX) * 4;
      if (art.rgba[source + 3] === 0) {
        continue;
      }
      for (let part = 0; part < 3; part++) {
        const value = art.rgba[source + part] + (next() - 0.5) * 2 * noise;
        rgba[target + part] = Math.max(0, Math.min(255, Math.round(value)));
      }
      rgba[target + 3] = 255;
    }
  }
  return { width, height, rgba };
}

/** Share of pixels that match within a small tolerance, transparency included. */
export function agreement(expected: RgbaImage, actual: RgbaImage): number {
  let same = 0;
  for (let pixel = 0; pixel < expected.width * expected.height; pixel++) {
    const offset = pixel * 4;
    const a = expected.rgba;
    const b = actual.rgba;
    if (a[offset + 3] === 0 || b[offset + 3] === 0) {
      if (a[offset + 3] === b[offset + 3]) same++;
      continue;
    }
    const close =
      Math.abs(a[offset] - b[offset]) <= 16 &&
      Math.abs(a[offset + 1] - b[offset + 1]) <= 16 &&
      Math.abs(a[offset + 2] - b[offset + 2]) <= 16;
    if (close) same++;
  }
  return same / (expected.width * expected.height);
}

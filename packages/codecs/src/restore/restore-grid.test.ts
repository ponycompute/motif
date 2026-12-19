import { describe, expect, test } from "bun:test";
import { type RgbaImage, restorePixelGrid } from "./restore-grid";

const PALETTE: [number, number, number][] = [
  [20, 24, 46],
  [190, 40, 52],
  [240, 200, 80],
  [60, 140, 220],
  [90, 180, 90],
  [245, 245, 240],
];

/** A deterministic pseudo-random sequence, so failures reproduce. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Pixel art of blobs and runs, so neighbouring pixels often share a colour as real art does. */
function makeArt(width: number, height: number, seed: number): RgbaImage {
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
function render(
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
function agreement(expected: RgbaImage, actual: RgbaImage): number {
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

describe("restorePixelGrid", () => {
  test("recovers art drawn at a whole-number scale", () => {
    const art = makeArt(32, 32, 1);
    const result = restorePixelGrid(render(art, 16, 0, 2, 10, 0));
    expect(result.image.width).toBe(32);
    expect(result.image.height).toBe(32);
    expect(result.pixelSize).toBeCloseTo(16, 0);
    expect(result.confidence).toBeGreaterThan(0.6);
    expect(agreement(art, result.image)).toBeGreaterThan(0.99);
  });

  test("recovers art drawn at a fractional scale with a drifting, noisy grid", () => {
    const art = makeArt(40, 30, 3);
    const result = restorePixelGrid(render(art, 7.3, 0, 4));
    expect(result.image.width).toBe(40);
    expect(result.image.height).toBe(30);
    expect(agreement(art, result.image)).toBeGreaterThan(0.97);
  });

  test("leaves out a margin around the art", () => {
    const art = makeArt(24, 24, 5);
    const result = restorePixelGrid(render(art, 12, 30, 6));
    // The margin is transparent, so it comes back as whole transparent cells, not art.
    expect(result.pixelSize).toBeCloseTo(12, 0);
    expect(result.image.width).toBeGreaterThanOrEqual(24);
    expect(result.image.width).toBeLessThanOrEqual(30);
  });

  test("keeps at most maxColors colours", () => {
    const art = makeArt(32, 32, 7);
    const result = restorePixelGrid(render(art, 10, 0, 8), { maxColors: 3 });
    expect(result.colors).toBeLessThanOrEqual(3);
  });

  test("merges noise so each art colour comes back as one colour", () => {
    const art = makeArt(32, 32, 9);
    const result = restorePixelGrid(render(art, 10, 0, 10, 12));
    expect(result.colors).toBeLessThanOrEqual(PALETTE.length);
  });

  test("uses a given resolution exactly", () => {
    const art = makeArt(20, 20, 11);
    const result = restorePixelGrid(render(art, 9.5, 0, 12), {
      targetWidth: 20,
      targetHeight: 20,
    });
    expect(result.image.width).toBe(20);
    expect(result.image.height).toBe(20);
    expect(agreement(art, result.image)).toBeGreaterThan(0.97);
  });

  test("uses a given pixel size", () => {
    const art = makeArt(32, 32, 13);
    const result = restorePixelGrid(render(art, 8, 0, 14), { pixelSize: 8 });
    expect(result.image.width).toBe(32);
    expect(agreement(art, result.image)).toBeGreaterThan(0.99);
  });

  test("refuses an image with no grid unless told the size", () => {
    const next = random(15);
    const rgba = new Uint8Array(64 * 64 * 4).map((_, index) =>
      index % 4 === 3 ? 255 : Math.floor(next() * 256),
    );
    expect(() => restorePixelGrid({ width: 64, height: 64, rgba })).toThrow(
      /No pixel grid/,
    );
  });

  test("rejects half a resolution and out-of-range options", () => {
    const image = render(makeArt(8, 8, 16), 8, 0, 17);
    expect(() => restorePixelGrid(image, { targetWidth: 8 })).toThrow(/both/);
    expect(() => restorePixelGrid(image, { maxColors: 0 })).toThrow(
      /maxColors/,
    );
    expect(() => restorePixelGrid(image, { pixelSize: -1 })).toThrow(
      /pixelSize/,
    );
  });

  test("restores a 1024x1024 image quickly", () => {
    const art = makeArt(64, 64, 18);
    const image = render(art, 16, 0, 19);
    const start = performance.now();
    const result = restorePixelGrid(image);
    const elapsed = performance.now() - start;
    expect(result.image.width).toBe(64);
    expect(agreement(art, result.image)).toBeGreaterThan(0.98);
    expect(elapsed).toBeLessThan(3000);
  });

  test("makes the background transparent, keeping the same colour inside the art", () => {
    // A white field with a dark ring around a white centre, 10x10 art at 12 px a pixel.
    const size = 10;
    const art = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const ring = x >= 3 && x <= 6 && y >= 3 && y <= 6;
        const centre = x >= 4 && x <= 5 && y >= 4 && y <= 5;
        art.set(
          ring && !centre ? [30, 30, 60, 255] : [250, 250, 250, 255],
          (y * size + x) * 4,
        );
      }
    }
    const image = render(
      { width: size, height: size, rgba: art },
      12,
      0,
      21,
      6,
      0,
    );
    const result = restorePixelGrid(image, { transparentBackground: true });
    expect(result.background).toMatch(/^#f/);
    // Trimmed to the ring: 4x4, its centre still white, its outside cut away.
    expect([result.image.width, result.image.height]).toEqual([4, 4]);
    const at = (x: number, y: number) => result.image.rgba[(y * 4 + x) * 4 + 3];
    expect(at(0, 0)).toBe(255);
    expect(at(1, 1)).toBe(255);
    expect(result.image.rgba[(1 * 4 + 1) * 4]).toBeGreaterThan(200);

    const kept = restorePixelGrid(image, {
      transparentBackground: true,
      trim: false,
    });
    expect([kept.image.width, kept.image.height]).toEqual([10, 10]);
    expect(kept.image.rgba[3]).toBe(0);
  });

  test("keeps the background when no colour fills the edge", () => {
    const art = makeArt(24, 24, 22);
    const result = restorePixelGrid(render(art, 10, 0, 23), {
      transparentBackground: true,
    });
    expect(result.background).toBeUndefined();
  });
});

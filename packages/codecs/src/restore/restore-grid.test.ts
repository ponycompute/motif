import { describe, expect, test } from "bun:test";
import {
  type RgbaImage,
  restorePixelGrid,
  restorePixelGrids,
} from "./restore-grid";
import { agreement, makeArt, PALETTE, random, render } from "./test-art";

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

  test("clears a painted checkerboard and the grid it would draw", () => {
    // Opaque art, without the near-white that a board would swallow, inside a transparent margin.
    const inner = makeArt(20, 16, 31);
    for (let offset = 0; offset < inner.rgba.length; offset += 4) {
      if (inner.rgba[offset + 3] === 0 || inner.rgba[offset] > 230) {
        inner.rgba.set([...PALETTE[1], 255], offset);
      }
    }
    const art = pad(inner, 4);
    const image = render(art, 9, 0, 32);
    // Squares of 12 screen pixels, which do not line up with the art's 9.
    for (let y = 0; y < image.height; y++) {
      for (let x = 0; x < image.width; x++) {
        const offset = (y * image.width + x) * 4;
        if (image.rgba[offset + 3] === 0) {
          const light = (Math.floor(x / 12) + Math.floor(y / 12)) % 2 === 0;
          image.rgba.set(
            light ? [255, 255, 255, 255] : [204, 204, 204, 255],
            offset,
          );
        }
      }
    }
    const result = restorePixelGrid(image, { transparentBackground: true });
    expect(result.background).toBe("checkerboard");
    expect([result.image.width, result.image.height]).toEqual([20, 16]);
    expect(agreement(inner, result.image)).toBeGreaterThan(0.97);
  });

  test("does not take a solid background for a checkerboard", () => {
    const image = render(pad(makeArt(16, 16, 33), 3), 8, 0, 34);
    for (let offset = 0; offset < image.rgba.length; offset += 4) {
      if (image.rgba[offset + 3] === 0) {
        image.rgba.set([250, 250, 250, 255], offset);
      }
    }
    const result = restorePixelGrid(image, { transparentBackground: true });
    expect(result.background).toBe("#fafafa");
  });
});

describe("restorePixelGrids", () => {
  test("restores frames on one grid, one palette and one trim", () => {
    const arts = [0, 1, 2].map((index) => makeArt(24, 20, 40 + index));
    // The same seed draws the same wobbling lines in every frame, as a generator's animation would.
    const frames = arts.map((art) => render(art, 6.5, 3, 50));
    const result = restorePixelGrids(frames);
    expect(result.images).toHaveLength(3);
    result.images.forEach((image, index) => {
      expect([image.width, image.height]).toEqual([24, 20]);
      expect(agreement(arts[index], image)).toBeGreaterThan(0.97);
    });
    expect(result.colors).toBeLessThanOrEqual(PALETTE.length);
  });

  test("trims to the box that holds every frame's art", () => {
    const left = pad(makeArt(8, 8, 60), 0);
    const a = place(left, 20, 12, 0, 2);
    const b = place(left, 20, 12, 12, 4);
    const result = restorePixelGrids([
      render(a, 8, 0, 61, 4, 0),
      render(b, 8, 0, 61, 4, 0),
    ]);
    expect(result.images.map((image) => [image.width, image.height])).toEqual([
      [20, 10],
      [20, 10],
    ]);
  });

  test("rejects frames of different sizes", () => {
    const art = makeArt(8, 8, 70);
    expect(() =>
      restorePixelGrids([render(art, 8, 0, 71), render(art, 9, 0, 71)]),
    ).toThrow("Every frame must be");
  });
});

/** The art with `margin` transparent pixels around it. */
function pad(art: RgbaImage, margin: number): RgbaImage {
  return place(
    art,
    art.width + margin * 2,
    art.height + margin * 2,
    margin,
    margin,
  );
}

/** The art drawn at (`x`, `y`) on a transparent canvas. */
function place(
  art: RgbaImage,
  width: number,
  height: number,
  x: number,
  y: number,
): RgbaImage {
  const rgba = new Uint8Array(width * height * 4);
  for (let row = 0; row < art.height; row++) {
    rgba.set(
      art.rgba.subarray(row * art.width * 4, (row + 1) * art.width * 4),
      ((row + y) * width + x) * 4,
    );
  }
  return { width, height, rgba };
}

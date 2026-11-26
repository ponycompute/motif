import { expect, test } from "bun:test";
import { MotifError } from "@motif/core";
import { encodeGif, type GifFrame } from "./encode";
import { decodeGif, renderFrames } from "./test-decoder";

type Pixel = readonly [number, number, number, number];

const RED: Pixel = [255, 0, 0, 255];
const BLUE: Pixel = [0, 0, 255, 255];
const CLEAR: Pixel = [0, 0, 0, 0];

function image(pixels: readonly Pixel[]): Uint8ClampedArray {
  return Uint8ClampedArray.from(pixels.flat());
}

/** What a GIF can show for straight-alpha input: fully transparent or fully opaque. */
function asGifShows(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const shown = new Uint8ClampedArray(rgba.length);
  for (let offset = 0; offset < rgba.length; offset += 4) {
    if (rgba[offset + 3] >= 128) {
      shown.set(rgba.subarray(offset, offset + 3), offset);
      shown[offset + 3] = 255;
    }
  }
  return shown;
}

function frames(images: Uint8ClampedArray[], durationMs = 100): GifFrame[] {
  return images.map((rgba) => ({ rgba, durationMs }));
}

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function distinctOpaqueColors(rgba: Uint8ClampedArray): number {
  const colors = new Set<number>();
  for (let offset = 0; offset < rgba.length; offset += 4) {
    if (rgba[offset + 3] === 255) {
      colors.add(
        (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2],
      );
    }
  }
  return colors.size;
}

/** width x height pixels where every pixel up to `count` has its own colour. */
function distinctColors(
  width: number,
  height: number,
  count: number,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel++) {
    const color = pixel % count;
    rgba.set([color & 0xff, (color >> 8) * 64, 77, 255], pixel * 4);
  }
  return rgba;
}

test("encodeGif writes the header, screen descriptor and trailer", () => {
  const gif = encodeGif(frames([image([RED, BLUE, RED])]), 3, 1);
  expect(String.fromCharCode(...gif.subarray(0, 6))).toBe("GIF89a");
  expect([...gif.subarray(6, 10)]).toEqual([3, 0, 1, 0]);
  // Global table flag, 8-bit colour resolution, two entries.
  expect(gif[10]).toBe(0xf0);
  expect([...gif.subarray(13, 19)]).toEqual([255, 0, 0, 0, 0, 255]);
  expect(gif[gif.length - 1]).toBe(0x3b);

  const wide = encodeGif(frames([new Uint8ClampedArray(300 * 4)]), 300, 1);
  expect([...wide.subarray(6, 10)]).toEqual([0x2c, 0x01, 1, 0]);
});

test("encodeGif round-trips a single opaque frame pixel-exactly", () => {
  const rgba = image([
    RED,
    [0, 255, 0, 255],
    BLUE,
    [10, 20, 30, 200],
    RED,
    [255, 255, 255, 128],
  ]);
  const gif = decodeGif(encodeGif(frames([rgba]), 3, 2));
  expect(gif.width).toBe(3);
  expect(gif.height).toBe(2);
  expect(gif.frames).toHaveLength(1);
  expect(gif.frames[0].transparentIndex).toBeUndefined();
  expect(gif.globalColorTable.length / 3).toBe(8);
  expect(renderFrames(gif)).toEqual([asGifShows(rgba)]);
});

test("encodeGif round-trips several frames with transparency", () => {
  const images = [
    image([RED, CLEAR, BLUE, [9, 9, 9, 127]]),
    image([CLEAR, RED, [50, 60, 70, 128], BLUE]),
    image([BLUE, BLUE, CLEAR, CLEAR]),
  ];
  const gif = decodeGif(encodeGif(frames(images), 2, 2));
  expect(gif.frames).toHaveLength(3);
  for (const frame of gif.frames) {
    expect(frame.transparentIndex).toBe(gif.backgroundIndex);
    expect(frame.disposal).toBe(2);
    expect([frame.left, frame.top, frame.width, frame.height]).toEqual([
      0, 0, 2, 2,
    ]);
  }
  // Transparent slot plus red, blue and the one other opaque colour.
  expect(gif.globalColorTable.length / 3).toBe(4);
  expect(renderFrames(gif)).toEqual(images.map(asGifShows));
});

test("a pixel that turns transparent does not show the previous frame through it", () => {
  const images = [
    image([RED, BLUE]),
    image([RED, CLEAR]),
    image([CLEAR, CLEAR]),
  ];
  const rendered = renderFrames(decodeGif(encodeGif(frames(images), 2, 1)));
  expect(rendered).toEqual(images.map(asGifShows));
  expect([...rendered[1].subarray(4, 8)]).toEqual([0, 0, 0, 0]);
});

test("encodeGif keeps up to 256 exact colours, or 255 plus transparency", () => {
  const opaque = distinctColors(32, 16, 256);
  const exact = decodeGif(encodeGif(frames([opaque]), 32, 16));
  expect(exact.globalColorTable.length / 3).toBe(256);
  expect(renderFrames(exact)).toEqual([opaque]);

  const withTransparency = distinctColors(32, 16, 255);
  withTransparency.fill(0, 0, 4);
  const exactWithTransparency = decodeGif(
    encodeGif(frames([withTransparency]), 32, 16),
  );
  expect(renderFrames(exactWithTransparency)).toEqual([
    asGifShows(withTransparency),
  ]);

  // Colours split across frames still share the one table.
  const first = distinctColors(16, 8, 128);
  const second = distinctColors(16, 8, 128).map((value, index) =>
    index % 4 === 2 ? 200 : value,
  );
  const split = decodeGif(encodeGif(frames([first, second]), 16, 8));
  expect(renderFrames(split)).toEqual([first, second]);
});

test("encodeGif quantises more than 255 colours deterministically", () => {
  const width = 64;
  const height = 64;
  const gradient = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      gradient.set([x * 4, y * 4, 255 - x * 2, 255], (y * width + x) * 4);
    }
  }
  gradient.fill(0, 0, 4);

  const bytes = encodeGif(frames([gradient]), width, height);
  expect(encodeGif(frames([gradient]), width, height)).toEqual(bytes);
  const gif = decodeGif(bytes);
  expect([gif.width, gif.height]).toEqual([width, height]);
  expect(gif.globalColorTable.length / 3).toBeLessThanOrEqual(256);

  const [rendered] = renderFrames(gif);
  expect(distinctOpaqueColors(rendered)).toBeLessThanOrEqual(255);
  expect([...rendered.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
  let worstError = 0;
  for (let offset = 4; offset < rendered.length; offset += 4) {
    expect(rendered[offset + 3]).toBe(255);
    for (let channel = 0; channel < 3; channel++) {
      worstError = Math.max(
        worstError,
        Math.abs(rendered[offset + channel] - gradient[offset + channel]),
      );
    }
  }
  expect(worstError).toBeLessThanOrEqual(12);
});

test("encodeGif quantises 256 colours when one slot is needed for transparency", () => {
  const rgba = distinctColors(32, 16, 256);
  rgba[3] = 0;
  rgba.set([0, 0, 0, 0], 256 * 4);
  const [rendered] = renderFrames(decodeGif(encodeGif(frames([rgba]), 32, 16)));
  expect(distinctOpaqueColors(rendered)).toBe(255);
  expect([...rendered.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
});

test("encodeGif survives LZW code-table overflow on noise", () => {
  const next = random(7);
  for (const colorCount of [2, 200]) {
    const palette = Array.from({ length: colorCount }, (_, index) => [
      index,
      (index * 37) & 0xff,
      (index * 91) & 0xff,
      255,
    ]);
    const images = [0, 1].map(() => {
      const rgba = new Uint8ClampedArray(256 * 256 * 4);
      for (let pixel = 0; pixel < 256 * 256; pixel++) {
        rgba.set(palette[Math.floor(next() * colorCount)], pixel * 4);
      }
      return rgba;
    });
    const gif = decodeGif(encodeGif(frames(images), 256, 256));
    for (const frame of gif.frames) {
      expect(frame.clearCodes).toBeGreaterThan(1);
    }
    expect(renderFrames(gif)).toEqual(images);
  }
});

test("encodeGif rounds delays to centiseconds without drifting, at least 2cs each", () => {
  const delaysFor = (durations: number[]): number[] =>
    decodeGif(
      encodeGif(
        durations.map((durationMs) => ({
          rgba: image([RED]),
          durationMs,
        })),
        1,
        1,
      ),
    ).frames.map((frame) => frame.delayCs);

  expect(delaysFor([100, 250, 1000])).toEqual([10, 25, 100]);
  const thirds = delaysFor([33, 33, 34, 33, 33, 34]);
  expect(thirds).toEqual([3, 4, 3, 3, 4, 3]);
  expect(thirds.reduce((sum, delay) => sum + delay, 0)).toBe(20);
  expect(delaysFor([1000 / 15, 1000 / 15, 1000 / 15])).toEqual([7, 6, 7]);
  // A frame raised to the 2cs minimum is paid back by the next one.
  expect(delaysFor([10, 100])).toEqual([2, 9]);
  expect(delaysFor([0, 0, 0])).toEqual([2, 2, 2]);
  expect(delaysFor([655_350])).toEqual([65_535]);
});

test("encodeGif writes the loop count as NETSCAPE2.0 repeats", () => {
  const loopCountFor = (loop?: number): number | undefined =>
    decodeGif(encodeGif(frames([image([RED])]), 1, 1, { loop })).loopCount;

  expect(loopCountFor()).toBe(0);
  expect(loopCountFor(0)).toBe(0);
  expect(loopCountFor(3)).toBe(2);
  expect(loopCountFor(1)).toBeUndefined();
});

test("encodeGif rejects invalid input with MotifError", () => {
  const pixel = image([RED]);
  const cases: (() => unknown)[] = [
    () => encodeGif([], 1, 1),
    () => encodeGif(frames([pixel]), 0, 1),
    () => encodeGif(frames([pixel]), 1, 65_536),
    () => encodeGif(frames([pixel]), 1.5, 1),
    () => encodeGif(frames([pixel, image([RED, RED])]), 1, 1),
    () => encodeGif([{ rgba: pixel, durationMs: -1 }], 1, 1),
    () => encodeGif([{ rgba: pixel, durationMs: Number.NaN }], 1, 1),
    () => encodeGif([{ rgba: pixel, durationMs: 655_351 }], 1, 1),
    () => encodeGif(frames([pixel]), 1, 1, { loop: -1 }),
    () => encodeGif(frames([pixel]), 1, 1, { loop: 2.5 }),
  ];
  for (const run of cases) {
    let caught: unknown;
    try {
      run();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(MotifError);
    expect((caught as MotifError).code).toBe("invalid_argument");
  }
});

import { expect, test } from "bun:test";
import { decodeGif } from "./decode";
import { encodeGif } from "./encode";
import { renderFrames, decodeGif as strictDecode } from "./test-decoder";

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

test("reads back what Motif's encoder writes, frame by frame", () => {
  const next = random(4);
  const width = 23;
  const height = 17;
  const images = Array.from({ length: 5 }, (_, frame) => {
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let pixel = 0; pixel < width * height; pixel++) {
      if (next() < 0.2) continue;
      const shade = (pixel * 7 + frame * 31) % 6;
      rgba.set(
        [shade * 40, 255 - shade * 30, (shade * 90) % 256, 255],
        pixel * 4,
      );
    }
    return rgba;
  });
  const bytes = encodeGif(
    images.map((rgba, index) => ({ rgba, durationMs: 50 + index * 10 })),
    width,
    height,
  );
  const decoded = decodeGif(bytes);
  expect([decoded.width, decoded.height]).toEqual([width, height]);
  const expected = renderFrames(strictDecode(bytes));
  expect(decoded.frames).toHaveLength(expected.length);
  decoded.frames.forEach((frame, index) => {
    expect([...frame.rgba]).toEqual([...expected[index]]);
    expect(frame.durationMs).toBe(50 + index * 10);
  });
});

test("reads a classic one-pixel transparent GIF", () => {
  const bytes = Uint8Array.from(
    atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"),
    (character) => character.charCodeAt(0),
  );
  const decoded = decodeGif(bytes);
  expect(decoded.frames).toHaveLength(1);
  expect([...decoded.frames[0].rgba]).toEqual([0, 0, 0, 0]);
  expect(decoded.frames[0].durationMs).toBe(100);
});

test("refuses what is not a GIF", () => {
  expect(() => decodeGif(new Uint8Array([1, 2, 3, 4, 5, 6]))).toThrow(
    /not a GIF/,
  );
});

import { expect, test } from "bun:test";
import { guessFrameSize, pngSize } from "./png-size";

test("pngSize reads the size from a PNG header and refuses anything else", () => {
  const header = Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 1, 0, 0,
    0, 0, 32,
  ]);
  expect(pngSize(header)).toEqual({ width: 256, height: 32 });
  expect(pngSize(header.subarray(0, 20))).toBeNull();
  expect(pngSize(new Uint8Array(24))).toBeNull();
});

test("guessFrameSize proposes square frames for a strip, and 32 px otherwise", () => {
  expect(guessFrameSize(128, 32, 1024)).toEqual({
    frameWidth: 32,
    frameHeight: 32,
  });
  expect(guessFrameSize(16, 64, 1024)).toEqual({
    frameWidth: 16,
    frameHeight: 16,
  });
  expect(guessFrameSize(96, 64, 1024)).toEqual({
    frameWidth: 32,
    frameHeight: 32,
  });
  // A square image gives no hint, and a guess never exceeds the image or the largest sprite.
  expect(guessFrameSize(20, 20, 1024)).toEqual({
    frameWidth: 20,
    frameHeight: 20,
  });
  expect(guessFrameSize(4096, 2048, 1024)).toEqual({
    frameWidth: 1024,
    frameHeight: 1024,
  });
});

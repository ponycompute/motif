import { expect, test } from "bun:test";
import { markPixelsChanged } from "../session/pixel-version";
import { isEmptyCel, resamplePixels, thumbnailSize } from "./cel-pixels";

test("thumbnails of small cels keep their size and large ones shrink in shape", () => {
  expect(thumbnailSize(32, 48)).toEqual({ width: 32, height: 48 });
  expect(thumbnailSize(1024, 512)).toEqual({ width: 72, height: 36 });
  expect(thumbnailSize(1, 1024)).toEqual({ width: 1, height: 72 });
});

test("resampling takes the nearest pixel and keeps the pixel format", () => {
  const indices = Uint8Array.from([1, 1, 2, 2, 1, 1, 2, 2]);
  const halved = resamplePixels(
    indices,
    { width: 4, height: 2 },
    { width: 2, height: 1 },
  );
  expect(halved).toEqual(Uint8Array.from([1, 2]));
  const words = Uint32Array.from([0xff0000ff, 0xff00ff00]);
  expect(
    resamplePixels(words, { width: 2, height: 1 }, { width: 1, height: 1 }),
  ).toBeInstanceOf(Uint32Array);
});

test("a cel stops counting as empty once a pixel is drawn in place", () => {
  const pixels = new Uint8Array(4);
  expect(isEmptyCel(undefined)).toBe(true);
  expect(isEmptyCel(pixels)).toBe(true);
  pixels[2] = 5;
  markPixelsChanged(pixels);
  expect(isEmptyCel(pixels)).toBe(false);
});

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodePng } from "./decode";
import { encodePng } from "./encode";

const FIXTURES = join(import.meta.dir, "../../test-fixtures/png");
const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(join(FIXTURES, name)));
/** Each fixture's pixels as Pillow reads them, RGBA in hex. */
const expected: Record<string, string> = JSON.parse(
  readFileSync(join(FIXTURES, "expected.json"), "utf8"),
);

describe("fixtures written by Pillow and ImageMagick", () => {
  for (const [name, rgba] of Object.entries(expected)) {
    test(`${name} decodes to the pixels Pillow reads`, () => {
      const image = decodePng(fixture(name));
      expect([image.width, image.height]).toEqual([9, 5]);
      expect(Buffer.from(image.rgba).toString("hex")).toBe(rgba);
    });
  }

  test("the fixtures cover every colour type, bit depth and filter", () => {
    expect(Object.keys(expected).sort()).toEqual([
      "animated.png",
      "filter-average.png",
      "filter-paeth.png",
      "filter-sub.png",
      "filter-up.png",
      "gray-alpha8.png",
      "gray-key.png",
      "gray1.png",
      "gray16.png",
      "gray2.png",
      "gray4.png",
      "gray8.png",
      "interlaced-palette4.png",
      "interlaced-rgba8.png",
      "palette1.png",
      "palette2.png",
      "palette4.png",
      "palette8.png",
      "rgb-key.png",
      "rgb8.png",
      "rgba16.png",
      "rgba8.png",
    ]);
  });
});

test("an indexed image reports its palette in order, with each colour's transparency", () => {
  // Pillow pads an 8-bit palette to 256 entries; the image's own seven come first.
  const { palette } = decodePng(fixture("palette8.png"));
  expect(palette).toHaveLength(256);
  expect(palette.slice(0, 7)).toEqual([
    "#00ff0000",
    "#28e111",
    "#50c322",
    "#78a53380",
    "#a08744",
    "#c86955",
    "#f04b66",
  ]);
  expect(decodePng(fixture("rgba8.png")).palette).toEqual([]);
});

test("16-bit images say whether keeping 8 bits lost anything", () => {
  // rgba16 repeats each byte, so its upper 8 bits are the whole value.
  expect(decodePng(fixture("rgba16.png")).reducedDepth).toBe(false);
  expect(decodePng(fixture("gray16.png")).reducedDepth).toBe(true);
  expect(decodePng(fixture("rgba8.png")).reducedDepth).toBe(false);
});

test("an animated PNG is recognised and gives its still image", () => {
  const image = decodePng(fixture("animated.png"));
  expect(image.animated).toBe(true);
  expect(image.rgba).toEqual(decodePng(fixture("rgba8.png")).rgba);
  expect(decodePng(fixture("rgba8.png")).animated).toBe(false);
});

test("what encodePng writes reads back unchanged", () => {
  const rgba = Uint8Array.from({ length: 7 * 3 * 4 }, (_, index) =>
    index % 4 === 3 ? 255 - index : (index * 37) % 256,
  );
  const image = decodePng(encodePng(rgba, 7, 3));
  expect([image.width, image.height]).toEqual([7, 3]);
  expect(image.rgba).toEqual(rgba);
});

test("files that are not PNGs, or are cut short, are refused in plain words", () => {
  expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow(
    "This is not a PNG file.",
  );
  expect(() =>
    decodePng(new TextEncoder().encode("GIF89a, not a PNG")),
  ).toThrow("This is not a PNG file.");
  const whole = fixture("rgba8.png");
  for (const length of [8, 20, 40, whole.length - 20]) {
    expect(() => decodePng(whole.subarray(0, length))).toThrow(
      "This PNG file is damaged or cut short, so it cannot be read.",
    );
  }
});

test("an image too large to be a sprite sheet is refused before it is decoded", () => {
  const huge = fixture("rgba8.png").slice();
  new DataView(huge.buffer).setUint32(16, 5000);
  new DataView(huge.buffer).setUint32(20, 5000);
  expect(() => decodePng(huge)).toThrow(
    "This PNG is 5000x5000 pixels, which is more than Motif opens.",
  );
});

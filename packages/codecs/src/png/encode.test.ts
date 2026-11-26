import { expect, test } from "bun:test";
import { unzlibSync } from "fflate";
import { encodePng } from "./encode";

test("encodePng writes a PNG whose pixel data decodes back to the input", () => {
  const rgba = Uint8Array.from([
    255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0, 1, 2, 3, 4,
  ]);
  const png = encodePng(rgba, 2, 2);
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

  const view = new DataView(png.buffer);
  expect(String.fromCharCode(...png.subarray(12, 16))).toBe("IHDR");
  expect(view.getUint32(16)).toBe(2);
  expect(view.getUint32(20)).toBe(2);
  // Known CRC of this IHDR, so a broken CRC table cannot pass.
  expect(Bun.hash.crc32(png.subarray(12, 29))).toBe(view.getUint32(29));

  const idatLength = view.getUint32(33);
  expect(String.fromCharCode(...png.subarray(37, 41))).toBe("IDAT");
  const scanlines = unzlibSync(png.subarray(41, 41 + idatLength));
  expect([...scanlines]).toEqual([
    0,
    ...rgba.subarray(0, 8),
    0,
    ...rgba.subarray(8, 16),
  ]);
  expect(
    String.fromCharCode(...png.subarray(png.length - 8, png.length - 4)),
  ).toBe("IEND");
});

test("encodePng rejects a buffer of the wrong size", () => {
  expect(() => encodePng(new Uint8Array(3), 1, 1)).toThrow(RangeError);
});

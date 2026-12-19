import { expect, test } from "bun:test";
import { celKey, flattenFrame } from "@motif/core";
import { zlibSync } from "fflate";
import { encodeGif } from "../gif/encode";
import { decodeAnimatedPng, isAnimatedPng } from "../png/decode";
import { encodePng } from "../png/encode";
import { agreement, makeArt, render } from "../restore/test-art";
import { importFile } from "./import-file";

const CRC_TABLE = new Uint32Array(256).map((_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function chunk(type: string, data: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(12 + data.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index++) {
    bytes[4 + index] = type.charCodeAt(index);
  }
  bytes.set(data, 8);
  let crc = 0xffffffff;
  for (const byte of bytes.subarray(4, 8 + data.length)) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return bytes;
}

interface ApngFrame {
  rgba: Uint8Array;
  width: number;
  height: number;
  x?: number;
  y?: number;
  delayMs: number;
  dispose?: number;
  blend?: number;
}

/** Writes an 8-bit RGBA animated PNG whose first frame is also its still image. */
function encodeApng(
  width: number,
  height: number,
  frames: ApngFrame[],
): Uint8Array {
  const parts: Uint8Array[] = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  ];
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, width);
  new DataView(header.buffer).setUint32(4, height);
  header[8] = 8;
  header[9] = 6;
  parts.push(chunk("IHDR", header));
  const control = new Uint8Array(8);
  new DataView(control.buffer).setUint32(0, frames.length);
  parts.push(chunk("acTL", control));
  let sequence = 0;
  frames.forEach((frame, index) => {
    const fctl = new Uint8Array(26);
    const view = new DataView(fctl.buffer);
    view.setUint32(0, sequence++);
    view.setUint32(4, frame.width);
    view.setUint32(8, frame.height);
    view.setUint32(12, frame.x ?? 0);
    view.setUint32(16, frame.y ?? 0);
    view.setUint16(20, frame.delayMs);
    view.setUint16(22, 1000);
    fctl[24] = frame.dispose ?? 0;
    fctl[25] = frame.blend ?? 0;
    parts.push(chunk("fcTL", fctl));
    const stride = frame.width * 4;
    const lines = new Uint8Array((stride + 1) * frame.height);
    for (let row = 0; row < frame.height; row++) {
      lines.set(
        frame.rgba.subarray(row * stride, (row + 1) * stride),
        row * (stride + 1) + 1,
      );
    }
    const data = zlibSync(lines);
    if (index === 0) {
      parts.push(chunk("IDAT", data));
    } else {
      const fdat = new Uint8Array(4 + data.length);
      new DataView(fdat.buffer).setUint32(0, sequence++);
      fdat.set(data, 4);
      parts.push(chunk("fdAT", fdat));
    }
  });
  parts.push(chunk("IEND", new Uint8Array(0)));
  const bytes = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

const solid = (width: number, height: number, color: number[]): Uint8Array => {
  const rgba = new Uint8Array(width * height * 4);
  for (let offset = 0; offset < rgba.length; offset += 4) {
    rgba.set(color, offset);
  }
  return rgba;
};

test("an animated PNG's frames are composited as a viewer shows them", () => {
  const red = [255, 0, 0, 255];
  const blue = [0, 0, 255, 255];
  const bytes = encodeApng(4, 4, [
    { rgba: solid(4, 4, red), width: 4, height: 4, delayMs: 80 },
    // A blue square drawn over, then cleared away again before the next frame.
    {
      rgba: solid(2, 2, blue),
      width: 2,
      height: 2,
      x: 1,
      y: 1,
      delayMs: 0,
      dispose: 1,
      blend: 1,
    },
    {
      rgba: solid(1, 1, [0, 0, 0, 0]),
      width: 1,
      height: 1,
      delayMs: 40,
      blend: 1,
    },
  ]);
  expect(isAnimatedPng(bytes)).toBe(true);
  expect(isAnimatedPng(encodePng(solid(2, 2, red), 2, 2))).toBe(false);
  const decoded = decodeAnimatedPng(bytes);
  expect(decoded.frames.map((frame) => frame.durationMs)).toEqual([
    80, 100, 40,
  ]);
  const pixel = (frame: number, x: number, y: number) => [
    ...decoded.frames[frame].rgba.subarray(
      (y * 4 + x) * 4,
      (y * 4 + x) * 4 + 4,
    ),
  ];
  expect(pixel(1, 0, 0)).toEqual(red);
  expect(pixel(1, 1, 1)).toEqual(blue);
  // Frame 1 was cleared to transparent where it drew; frame 2 draws nothing visible over that.
  expect(pixel(2, 1, 1)).toEqual([0, 0, 0, 0]);
  expect(pixel(2, 0, 0)).toEqual(red);
});

test("an animated PNG opens as one layer with a cel per frame", () => {
  const frames = [0, 1, 2].map((index) =>
    solid(3, 2, [index * 100, 50, 0, 255]),
  );
  const bytes = encodeApng(
    3,
    2,
    frames.map((rgba, index) => ({
      rgba,
      width: 3,
      height: 2,
      delayMs: 50 + index * 10,
    })),
  );
  const { sprite, warnings } = importFile("walk.png", bytes);
  expect(warnings).toEqual([]);
  expect(sprite.layers).toHaveLength(1);
  expect(sprite.frames.map((frame) => frame.durationMs)).toEqual([50, 60, 70]);
  sprite.frames.forEach((frame, index) => {
    expect(
      sprite.cels.has(celKey({ layer: sprite.layers[0].id, frame: frame.id })),
    ).toBe(true);
    expect([...flattenFrame(sprite, frame.id).subarray(0, 4)]).toEqual([
      index * 100,
      50,
      0,
      255,
    ]);
  });
});

test("a GIF opens as an animation, with its frame durations", () => {
  const width = 5;
  const height = 4;
  const frames = [0, 1, 2, 3].map((index) => ({
    rgba: new Uint8ClampedArray(
      solid(width, height, [index * 60, 200, 30, 255]),
    ),
    durationMs: 120,
  }));
  const { sprite } = importFile("idle.gif", encodeGif(frames, width, height));
  expect([sprite.width, sprite.height]).toEqual([5, 4]);
  expect(sprite.frames).toHaveLength(4);
  expect(sprite.frames.every((frame) => frame.durationMs === 120)).toBe(true);
  expect([...flattenFrame(sprite, sprite.frames[3].id).subarray(0, 4)]).toEqual(
    [180, 200, 30, 255],
  );
});

test("a generated GIF animation is restored on one grid, every frame the same size", () => {
  const arts = [0, 1, 2].map((index) => makeArt(16, 12, 80 + index));
  const images = arts.map((art) => render(art, 8, 0, 90, 6, 0));
  const { width, height } = images[0];
  const bytes = encodeGif(
    images.map((image) => ({
      rgba: new Uint8ClampedArray(image.rgba),
      durationMs: 90,
    })),
    width,
    height,
  );
  const result = importFile("run.gif", bytes, undefined, {});
  expect(result.restored?.sourceWidth).toBe(width);
  expect(result.restored?.pixelSize).toBeCloseTo(8, 0);
  const { sprite } = result;
  expect(sprite.frames).toHaveLength(3);
  sprite.frames.forEach((frame, index) => {
    const rgba = flattenFrame(sprite, frame.id);
    expect(
      agreement(arts[index], {
        width: sprite.width,
        height: sprite.height,
        rgba: new Uint8Array(rgba),
      }),
    ).toBeGreaterThan(0.95);
  });
});

test("only images can have their grid restored", () => {
  expect(() =>
    importFile("hero.pxo", new Uint8Array(4), undefined, {}),
  ).toThrow("Only a PNG or a GIF");
});

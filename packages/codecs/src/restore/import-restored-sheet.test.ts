import { expect, test } from "bun:test";
import { importFile } from "../import/import-file";
import { encodePng } from "../png/encode";

/** A 4-frame strip of a 12x12 ball moving right, two colours on transparent. */
function strip(): Uint8Array {
  const frame = 12;
  const frames = 4;
  const width = frame * frames;
  const art = new Uint8Array(width * frame * 4);
  for (let index = 0; index < frames; index++) {
    for (let y = 0; y < frame; y++) {
      for (let x = 0; x < frame; x++) {
        const dx = x - (4 + index);
        const dy = y - 6;
        const distance = dx * dx + dy * dy;
        if (distance <= 9) {
          const color = distance <= 2 ? [250, 220, 90] : [200, 60, 40];
          art.set([...color, 255], (y * width + index * frame + x) * 4);
        }
      }
    }
  }
  return art;
}

/** Draws the strip at `scale` screen pixels a pixel with noise, as a generator would. */
function blownUp(scale: number): { png: Uint8Array; art: Uint8Array } {
  const art = strip();
  const artWidth = 48;
  const artHeight = 12;
  const width = artWidth * scale;
  const height = artHeight * scale;
  const rgba = new Uint8Array(width * height * 4);
  let state = 3;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const source =
        (Math.floor(y / scale) * artWidth + Math.floor(x / scale)) * 4;
      if (art[source + 3] === 0) {
        continue;
      }
      state = (state * 1103515245 + 12345) >>> 0;
      const noise = (state % 11) - 5;
      rgba.set(
        [
          art[source] + noise,
          art[source + 1] + noise,
          art[source + 2] + noise,
          255,
        ],
        (y * width + x) * 4,
      );
    }
  }
  return { png: encodePng(rgba, width, height), art };
}

test("restores every frame of a sheet on one grid and one palette", () => {
  const { png, art } = blownUp(10);
  const { sprite, restored } = importFile(
    "ball.png",
    png,
    { frameWidth: 120, frameHeight: 120 },
    {},
  );
  expect(restored?.pixelSize).toBeCloseTo(10, 0);
  expect([sprite.width, sprite.height]).toEqual([12, 12]);
  expect(sprite.frames).toHaveLength(4);
  // Two colours plus transparent, shared by every frame.
  expect(sprite.palette.colors).toHaveLength(3);
  // Each frame matches its part of the strip, opaque where the art is.
  sprite.frames.forEach((frame, index) => {
    const pixels = sprite.cels.get(`L1:${frame.id}`)?.pixels;
    expect(pixels).toBeDefined();
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 12; x++) {
        const opaque = art[(y * 48 + index * 12 + x) * 4 + 3] > 0;
        expect((pixels?.[y * 12 + x] ?? 0) > 0).toBe(opaque);
      }
    }
  });
});

test("takes a frame's art size when given", () => {
  const { png } = blownUp(8);
  const { sprite } = importFile(
    "ball.png",
    png,
    { frameWidth: 96, frameHeight: 96, frameCount: 3 },
    { targetWidth: 12, targetHeight: 12 },
  );
  expect([sprite.width, sprite.height]).toEqual([12, 12]);
  expect(sprite.frames).toHaveLength(3);
});

test("refuses frame data with a restore", () => {
  const { png } = blownUp(8);
  expect(() => importFile("ball.png", png, { frameData: "{}" }, {})).toThrow(
    /cut by a frame size/,
  );
});

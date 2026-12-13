import { describe, expect, test } from "bun:test";
import { applyOps, createSprite, flattenFrame, type Sprite } from "@motif/core";
import { renderExport } from "../export/render-export";
import { Canvas, type Color, expectFrame } from "../import/test-support";
import { encodePng } from "../png/encode";
import { importSpriteSheet, looksLikeFrameData } from "./import-sheet";

const RED: Color = [255, 0, 0, 255];
const GREEN: Color = [0, 255, 0, 255];
const BLUE: Color = [0, 0, 255, 255];
const HALF: Color = [10, 20, 30, 128];
const options = { id: "sprite", name: "hero" };

const png = (canvas: Canvas): Uint8Array =>
  encodePng(canvas.rgba, canvas.width, canvas.height);

/** What one frame should show: `colors` drawn row-major from the top-left corner. */
function picture(width: number, height: number, colors: Color[]) {
  return new Uint8ClampedArray(
    new Canvas(width, height).draw(0, 0, width, colors).rgba,
  );
}

const CLEAR: Color = [0, 0, 0, 0];

describe("cutting a sheet as an even grid", () => {
  // Four 2x1 cells in a 4x2 image: red|green, blue|half.
  const sheet = new Canvas(4, 2)
    .draw(0, 0, 2, [RED, RED])
    .draw(2, 0, 2, [GREEN, CLEAR])
    .draw(0, 1, 2, [CLEAR, BLUE])
    .draw(2, 1, 2, [HALF, HALF]);

  test("cells become frames left to right, then top to bottom", () => {
    const { sprite, warnings } = importSpriteSheet(
      png(sheet),
      { frameWidth: 2, frameHeight: 1 },
      options,
    );
    expect(warnings).toEqual([]);
    expect([sprite.name, sprite.width, sprite.height]).toEqual(["hero", 2, 1]);
    expect(sprite.layers).toHaveLength(1);
    expect(sprite.frames).toEqual([
      { id: "F1", durationMs: 100 },
      { id: "F2", durationMs: 100 },
      { id: "F3", durationMs: 100 },
      { id: "F4", durationMs: 100 },
    ]);
    expectFrame(sprite, "F1", picture(2, 1, [RED, RED]));
    expectFrame(sprite, "F2", picture(2, 1, [GREEN, CLEAR]));
    expectFrame(sprite, "F3", picture(2, 1, [CLEAR, BLUE]));
    expectFrame(sprite, "F4", picture(2, 1, [HALF, HALF]));
  });

  test("frameCount takes only the first cells", () => {
    const { sprite, warnings } = importSpriteSheet(
      png(sheet),
      { frameWidth: 2, frameHeight: 1, frameCount: 3 },
      options,
    );
    expect(warnings).toEqual([]);
    expect(sprite.frames.map((frame) => frame.id)).toEqual(["F1", "F2", "F3"]);
  });

  test("empty cells at the end are left out, unless the number of frames is given", () => {
    const padded = new Canvas(6, 2).draw(0, 0, 2, [RED, GREEN]).set(2, 0, BLUE);
    const cut = importSpriteSheet(
      png(padded),
      { frameWidth: 2, frameHeight: 1 },
      options,
    );
    expect(cut.sprite.frames).toHaveLength(2);
    expect(cut.warnings).toEqual([
      "The last 4 cells of the sheet are empty and were left out. To keep them as blank frames, give the number of frames (6).",
    ]);

    const kept = importSpriteSheet(
      png(padded),
      { frameWidth: 2, frameHeight: 1, frameCount: 6 },
      options,
    );
    expect(kept.sprite.frames).toHaveLength(6);
    expect(kept.warnings).toEqual([]);
    expectFrame(kept.sprite, "F6", picture(2, 1, [CLEAR, CLEAR]));

    const oneLess = new Canvas(4, 1).set(0, 0, RED);
    expect(
      importSpriteSheet(
        png(oneLess),
        { frameWidth: 2, frameHeight: 1 },
        options,
      ).warnings,
    ).toEqual([
      "The last cell of the sheet is empty and was left out. To keep it as a blank frame, give the number of frames (2).",
    ]);
  });

  test("a wholly empty sheet still has one frame", () => {
    const { sprite } = importSpriteSheet(
      png(new Canvas(4, 2)),
      { frameWidth: 2, frameHeight: 2 },
      options,
    );
    expect(sprite.frames).toHaveLength(1);
  });

  test("pixels past the last whole frame are left out and said so", () => {
    const uneven = new Canvas(5, 3)
      .draw(0, 0, 2, [RED, RED, RED, RED])
      .set(2, 0, GREEN);
    const { sprite, warnings } = importSpriteSheet(
      png(uneven),
      { frameWidth: 2, frameHeight: 2 },
      options,
    );
    expect(sprite.frames).toHaveLength(2);
    expect(warnings).toEqual([
      "The image is 5x3, which is not a whole number of 2x2 frames; 1 px at the right and 1 px at the bottom were left out.",
    ]);
  });

  test("frame sizes that cannot work are refused with the numbers that would", () => {
    const cut =
      (frameWidth: number, frameHeight: number, frameCount?: number) => () =>
        importSpriteSheet(
          png(sheet),
          { frameWidth, frameHeight, frameCount },
          options,
        );
    expect(cut(8, 1)).toThrow("Frames of 8x1 do not fit in this 4x2 image.");
    expect(cut(0, 1)).toThrow(
      "frameWidth must be a whole number from 1 to 1024; got 0.",
    );
    expect(cut(2, 1.5)).toThrow(
      "frameHeight must be a whole number from 1 to 1024; got 1.5.",
    );
    expect(cut(2, 1, 5)).toThrow(
      "frameCount must be a whole number from 1 to 4, the number of 2x1 frames this 4x2 image holds; got 5.",
    );
  });
});

function animated(): Sprite {
  const sprite = createSprite({
    id: "s",
    name: "hero",
    width: 2,
    height: 2,
    palette: ["#ff0000", "#00ff00", "#0000ff80"],
  });
  applyOps(sprite, [
    { type: "add_frame", durationMs: 80 },
    { type: "add_frame", durationMs: 250 },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [
        { x: 0, y: 0, color: 1 },
        { x: 1, y: 1, color: 3 },
      ],
    },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F2" },
      pixels: [{ x: 1, y: 0, color: 2 }],
    },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F3" },
      pixels: [
        { x: 0, y: 1, color: 3 },
        { x: 1, y: 1, color: 1 },
      ],
    },
    { type: "set_tag", name: "run", fromFrame: "F2", toFrame: "F3" },
  ]);
  return sprite;
}

/** Exports a sprite as a sheet the way `export` does, returning the image and its frame data. */
function exported(sprite: Sprite, scale: number, columns?: number) {
  const { files } = renderExport(sprite, {
    format: "spritesheet",
    path: "hero.png",
    scale,
    columns,
  });
  return {
    image: files[0].bytes,
    frameData: new TextDecoder().decode(files[1].bytes),
  };
}

describe("cutting a sheet by its frame data", () => {
  for (const [scale, columns] of [
    [1, undefined],
    [1, 2],
    [3, 2],
  ] as const) {
    test(`a sheet Motif exported at ${scale}x, ${columns ?? "one row"}, opens as the sprite it came from`, () => {
      const original = animated();
      const { image, frameData } = exported(original, scale, columns);
      const { sprite, warnings } = importSpriteSheet(
        image,
        { frameData },
        options,
      );
      expect(warnings).toEqual([]);
      expect([sprite.width, sprite.height]).toEqual([2, 2]);
      expect(sprite.frames).toEqual(original.frames);
      expect(sprite.tags).toEqual(original.tags);
      for (const frame of original.frames) {
        expectFrame(sprite, frame.id, flattenFrame(original, frame.id));
      }
    });
  }

  test("a sheet that claims an enlargement its pixels do not show is imported as it is", () => {
    const { frameData } = exported(animated(), 2);
    // Same layout as the 2x export, but every pixel differs from its neighbours.
    const noisy = new Canvas(12, 4);
    for (let index = 0; index < 48; index++) {
      noisy.set(index % 12, Math.floor(index / 12), [index, 0, 0, 255]);
    }
    const { sprite, warnings } = importSpriteSheet(
      png(noisy),
      { frameData },
      options,
    );
    expect([sprite.width, sprite.height]).toEqual([4, 4]);
    expect(warnings).toContain(
      "The frame data says the sheet was enlarged 2x, but its pixels are not 2x2 blocks, so it was imported at the size it is.",
    );
  });

  test("frames keyed by name and trimmed frames land where the data says", () => {
    // A 3x3 canvas whose two frames were trimmed to their drawn pixels and packed side by side.
    const sheet = new Canvas(3, 2)
      .draw(0, 0, 1, [RED, GREEN])
      .draw(1, 0, 2, [BLUE, BLUE]);
    const frameData = JSON.stringify({
      frames: {
        "hero 0.png": {
          frame: { x: 0, y: 0, w: 1, h: 2 },
          rotated: false,
          trimmed: true,
          spriteSourceSize: { x: 2, y: 1, w: 1, h: 2 },
          sourceSize: { w: 3, h: 3 },
          duration: 70,
        },
        "hero 1.png": {
          frame: { x: 1, y: 0, w: 2, h: 1 },
          rotated: false,
          trimmed: true,
          spriteSourceSize: { x: 0, y: 0, w: 2, h: 1 },
          sourceSize: { w: 3, h: 3 },
        },
      },
      meta: {
        scale: "1",
        frameTags: [
          { name: "idle", from: 0, to: 1, direction: "pingpong" },
          { name: "broken" },
        ],
      },
    });
    const { sprite, warnings } = importSpriteSheet(
      png(sheet),
      { frameData },
      options,
    );
    expect([sprite.width, sprite.height]).toEqual([3, 3]);
    expect(sprite.frames).toEqual([
      { id: "F1", durationMs: 70 },
      { id: "F2", durationMs: 100 },
    ]);
    expect(sprite.tags).toEqual([
      { name: "idle", fromFrame: "F1", toFrame: "F2" },
    ]);
    expect(warnings).toEqual([
      'Tag "idle" plays pingpong; Motif tags always play forward.',
    ]);
    expectFrame(
      sprite,
      "F1",
      new Uint8ClampedArray(new Canvas(3, 3).draw(2, 1, 1, [RED, GREEN]).rgba),
    );
    expectFrame(
      sprite,
      "F2",
      new Uint8ClampedArray(new Canvas(3, 3).draw(0, 0, 2, [BLUE, BLUE]).rgba),
    );
  });

  test("frame data that cannot be used says what is wrong with it", () => {
    const sheet = png(new Canvas(4, 2).set(0, 0, RED));
    const open = (data: unknown) => () =>
      importSpriteSheet(
        sheet,
        { frameData: typeof data === "string" ? data : JSON.stringify(data) },
        options,
      );
    const noFrames =
      'The frame data lists no frames. Motif reads the .json that Aseprite, Motif and most packers write beside a sheet, with a "frames" list.';
    expect(open("not json")).toThrow(noFrames);
    expect(open({ frames: [] })).toThrow(noFrames);
    expect(open({ name: "package" })).toThrow(noFrames);
    expect(open({ frames: [{ frame: { x: 0, y: 0, w: 2 } }] })).toThrow(
      "Frame 1 in the frame data has no usable rectangle.",
    );
    expect(
      open({
        frames: [
          { frame: { x: 0, y: 0, w: 2, h: 2 } },
          { frame: { x: 2, y: 0, w: 2, h: 2 }, rotated: true },
        ],
      }),
    ).toThrow(
      "Frame 2 in the frame data is stored rotated, which Motif cannot read. Export the sheet without rotation.",
    );
    expect(open({ frames: [{ frame: { x: 2, y: 0, w: 4, h: 2 } }] })).toThrow(
      "Frame 1 in the frame data (4x2 at 2, 0) lies outside the 4x2 image, so the data does not belong to this image.",
    );
  });
});

test("frame data is told apart from other JSON files", () => {
  expect(looksLikeFrameData('{"frames":[]}')).toBe(true);
  expect(looksLikeFrameData('{"frames":{"a":{}}}')).toBe(true);
  expect(looksLikeFrameData('{"name":"my-game","version":"1.0.0"}')).toBe(
    false,
  );
  expect(looksLikeFrameData('{"frames":12}')).toBe(false);
  expect(looksLikeFrameData("[1,2,3]")).toBe(false);
  expect(looksLikeFrameData("not json")).toBe(false);
});

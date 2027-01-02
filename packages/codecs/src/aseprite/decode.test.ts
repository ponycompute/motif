import { describe, expect, test } from "bun:test";
import { applyOps, flattenFrame, MotifError } from "@motif/core";
import { renderExport } from "../export/render-export";
import {
  Canvas,
  type Color,
  composite,
  expectFrame,
} from "../import/test-support";
import { decodeAseprite } from "./decode";
import { encodeAseprite } from "./encode";
import { type AseSpec, writeAseprite } from "./test-writer";

const options = { id: "imported", name: "Hero" };
const decode = (spec: AseSpec) => decodeAseprite(writeAseprite(spec), options);

const RED: Color = [255, 0, 0, 255];
const GREEN: Color = [0, 255, 0, 255];
const BLUE: Color = [0, 0, 255, 255];
const WHITE: Color = [255, 255, 255, 255];
const HALF_WHITE: Color = [255, 255, 255, 128];
const CLEAR: Color = [0, 0, 0, 0];

function expectError(spec: AseSpec | Uint8Array, message: RegExp): void {
  const bytes = spec instanceof Uint8Array ? spec : writeAseprite(spec);
  let error: unknown;
  try {
    decodeAseprite(bytes, options);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(MotifError);
  expect((error as MotifError).code).toBe("invalid_argument");
  expect((error as MotifError).message).toMatch(message);
}

describe("RGBA files", () => {
  const spec: AseSpec = {
    width: 4,
    height: 3,
    depth: 32,
    frameDurations: [100, 250],
    layers: [
      { name: "back" },
      { name: "front", opacity: 128 },
      { name: "hidden", visible: false },
    ],
    cels: [
      {
        layer: 0,
        frame: 0,
        kind: "compressed",
        x: -1,
        y: 0,
        width: 3,
        height: 2,
        pixels: [RED, GREEN, BLUE, BLUE, RED, GREEN].flat(),
      },
      {
        layer: 1,
        frame: 0,
        kind: "raw",
        x: 2,
        y: 1,
        width: 3,
        height: 3,
        pixels: [
          HALF_WHITE,
          BLUE,
          RED,
          GREEN,
          CLEAR,
          RED,
          RED,
          RED,
          RED,
        ].flat(),
      },
      {
        layer: 2,
        frame: 0,
        kind: "compressed",
        width: 1,
        height: 1,
        pixels: GREEN,
      },
      {
        layer: 0,
        frame: 1,
        kind: "raw",
        x: 3,
        y: 2,
        width: 1,
        height: 1,
        pixels: BLUE,
      },
    ],
  };

  test("cels land at their offsets, clipped to the canvas, under layer opacity", () => {
    const { sprite, warnings } = decode(spec);
    expect(warnings).toEqual([]);
    expect([sprite.id, sprite.name, sprite.width, sprite.height]).toEqual([
      "imported",
      "Hero",
      4,
      3,
    ]);
    expect(sprite.layers).toEqual([
      { id: "L1", name: "back", visible: true, opacity: 1 },
      { id: "L2", name: "front", visible: true, opacity: 128 / 255 },
      { id: "L3", name: "hidden", visible: false, opacity: 1 },
    ]);
    expect(sprite.frames).toEqual([
      { id: "F1", durationMs: 100 },
      { id: "F2", durationMs: 250 },
    ]);
    expect([...sprite.cels.keys()].sort()).toEqual([
      "L1:F1",
      "L1:F2",
      "L2:F1",
      "L2:F2",
      "L3:F1",
      "L3:F2",
    ]);
    for (const cel of sprite.cels.values()) {
      expect(cel.pixels.length).toBe(12);
    }
    expect([sprite.nextLayerNumber, sprite.nextFrameNumber]).toEqual([4, 3]);
    expect(sprite.palette.colors[0]).toBe("#00000000");
    expect(sprite.colorMode).toBe("rgb");

    const back = new Canvas(4, 3).draw(-1, 0, 3, [
      RED,
      GREEN,
      BLUE,
      BLUE,
      RED,
      GREEN,
    ]);
    const front = new Canvas(4, 3).draw(2, 1, 3, [
      HALF_WHITE,
      BLUE,
      RED,
      GREEN,
      CLEAR,
      RED,
    ]);
    const hidden = new Canvas(4, 3).set(0, 0, GREEN);
    expectFrame(
      sprite,
      "F1",
      composite(4, 3, [
        { canvas: back },
        { canvas: front, opacity: 128 / 255 },
        { canvas: hidden, visible: false },
      ]),
    );
    expectFrame(
      sprite,
      "F2",
      composite(4, 3, [{ canvas: new Canvas(4, 3).set(3, 2, BLUE) }]),
    );
  });

  test("layer opacity is ignored unless the header says it is valid", () => {
    expect(decode({ ...spec, flags: 0 }).sprite.layers[1].opacity).toBe(1);
  });

  test("the new chunk count is used when the old field says 0xFFFF", () => {
    const { sprite } = decode({ ...spec, newChunkCount: true });
    expect(flattenFrame(sprite, "F2")).toEqual(
      flattenFrame(decode(spec).sprite, "F2"),
    );
  });

  test("user data, slices, colour profiles and other chunks leave the picture as it is", () => {
    const plain = decode(spec).sprite;
    const noisy = decode({
      ...spec,
      noise: true,
      tags: [{ name: "all", from: 0, to: 1 }],
    });
    expect(noisy.warnings).toEqual([]);
    expect(noisy.sprite.tags).toEqual([
      {
        name: "all",
        fromFrame: "F1",
        toFrame: "F2",
        userData: { text: "note", color: "#010203" },
      },
    ]);
    for (const frame of ["F1", "F2"]) {
      expect(flattenFrame(noisy.sprite, frame)).toEqual(
        flattenFrame(plain, frame),
      );
    }
  });

  test("frames without a duration use the header speed", () => {
    const { sprite } = decode({ ...spec, frameDurations: [0, 40], speed: 70 });
    expect(sprite.frames.map((frame) => frame.durationMs)).toEqual([70, 40]);
  });
});

describe("indexed files", () => {
  const spec: AseSpec = {
    width: 3,
    height: 2,
    depth: 8,
    transparentIndex: 2,
    frameDurations: [100],
    palettes: [
      {
        chunk: "new",
        colors: [
          [10, 10, 10],
          [200, 0, 0],
          [9, 9, 9],
          [0, 200, 0],
          [0, 0, 200, 128],
        ],
      },
    ],
    layers: [{ name: "bg", background: true }, { name: "fg" }],
    cels: [
      {
        layer: 0,
        frame: 0,
        kind: "raw",
        width: 3,
        height: 2,
        pixels: [0, 1, 2, 3, 4, 2],
      },
      {
        layer: 1,
        frame: 0,
        kind: "compressed",
        x: 1,
        y: 1,
        width: 2,
        height: 1,
        pixels: [2, 3],
      },
    ],
  };

  test("the transparent index becomes 0 and the palette keeps its order", () => {
    const { sprite, warnings } = decode(spec);
    expect(warnings).toEqual([]);
    expect(sprite.palette.colors).toEqual([
      "#00000000",
      "#0a0a0a",
      "#c80000",
      "#00c800",
      "#0000c880",
      // The opaque background layer shows the transparent index's colour and full alpha.
      "#090909",
      "#0000c8",
    ]);
    expect([...(sprite.cels.get("L1:F1")?.pixels ?? [])]).toEqual([
      1, 2, 5, 3, 6, 5,
    ]);
    expect([...(sprite.cels.get("L2:F1")?.pixels ?? [])]).toEqual([
      0, 0, 0, 0, 0, 3,
    ]);
    const bg = new Canvas(3, 2).draw(0, 0, 3, [
      [10, 10, 10, 255],
      [200, 0, 0, 255],
      [9, 9, 9, 255],
      [0, 200, 0, 255],
      [0, 0, 200, 255],
      [9, 9, 9, 255],
    ]);
    const fg = new Canvas(3, 2).set(2, 1, [0, 200, 0, 255]);
    expectFrame(
      sprite,
      "F1",
      composite(3, 2, [{ canvas: bg }, { canvas: fg }]),
    );
  });

  test("old palette chunks are read, 6-bit ones scaled up", () => {
    const base: AseSpec = {
      ...spec,
      transparentIndex: 0,
      layers: [{ name: "fg" }],
      cels: [
        {
          layer: 0,
          frame: 0,
          kind: "raw",
          width: 2,
          height: 1,
          pixels: [1, 2],
        },
      ],
    };
    const old = decode({
      ...base,
      palettes: [
        {
          chunk: "old",
          colors: [
            [0, 0, 0],
            [255, 0, 0],
            [0, 255, 0],
          ],
        },
      ],
    }).sprite;
    expect(old.palette.colors).toEqual(["#00000000", "#ff0000", "#00ff00"]);
    const sixBit = decode({
      ...base,
      palettes: [
        {
          chunk: "old6bit",
          colors: [
            [0, 0, 0],
            [63, 0, 0],
            [0, 32, 63],
          ],
        },
      ],
    }).sprite;
    expect(sixBit.palette.colors).toEqual(["#00000000", "#ff0000", "#0082ff"]);
    const skipped = decode({
      ...base,
      palettes: [{ chunk: "old", first: 1, colors: [[1, 2, 3]] }],
    }).sprite;
    expect(skipped.palette.colors.slice(0, 2)).toEqual([
      "#00000000",
      "#010203",
    ]);
  });

  test("the new palette chunk wins over old ones in the same frame", () => {
    const { sprite } = decode({
      ...spec,
      transparentIndex: 0,
      palettes: [
        {
          chunk: "old",
          colors: [
            [0, 0, 0],
            [1, 2, 3],
          ],
        },
        {
          chunk: "new",
          colors: [
            [0, 0, 0],
            [4, 5, 6],
          ],
        },
      ],
      layers: [{ name: "fg" }],
      cels: [
        { layer: 0, frame: 0, kind: "raw", width: 1, height: 1, pixels: [1] },
      ],
    });
    expect(sprite.palette.colors).toEqual(["#00000000", "#040506"]);
  });

  test("a palette change on a later frame recolours that frame, linked cels included", () => {
    const { sprite, warnings } = decode({
      width: 2,
      height: 1,
      depth: 8,
      frameDurations: [100, 100, 100],
      palettes: [
        {
          chunk: "new",
          colors: [
            [0, 0, 0],
            [255, 0, 0],
          ],
        },
        { chunk: "new", frame: 2, first: 1, size: 2, colors: [[0, 0, 255]] },
      ],
      layers: [{ name: "dot" }],
      cels: [
        {
          layer: 0,
          frame: 0,
          kind: "raw",
          x: 1,
          width: 1,
          height: 1,
          pixels: [1],
        },
        { layer: 0, frame: 1, kind: "linked", linkFrame: 0 },
        { layer: 0, frame: 2, kind: "linked", linkFrame: 0 },
      ],
    });
    expect(warnings).toEqual([]);
    expect(sprite.palette.colors).toEqual(["#00000000", "#ff0000", "#0000ff"]);
    // Frames 1 and 2 share a palette, so they stay linked; frame 3's colours differ.
    expect(sprite.cels.get("L1:F2")).toBe(sprite.cels.get("L1:F1"));
    expect(sprite.cels.get("L1:F3")).not.toBe(sprite.cels.get("L1:F1"));
    const dot = (color: Color) =>
      composite(2, 1, [{ canvas: new Canvas(2, 1).set(1, 0, color) }]);
    expectFrame(sprite, "F1", dot(RED));
    expectFrame(sprite, "F2", dot(RED));
    expectFrame(sprite, "F3", dot(BLUE));
  });

  test("unused palette colours make way when the pixels need more room", () => {
    const { sprite, warnings } = decode({
      width: 2,
      height: 1,
      depth: 8,
      frameDurations: [100],
      palettes: [
        {
          chunk: "new",
          colors: Array.from({ length: 256 }, (_, index) => [index, 0, 0]),
        },
      ],
      layers: [{ name: "bg", background: true }],
      cels: [
        {
          layer: 0,
          frame: 0,
          kind: "raw",
          width: 2,
          height: 1,
          pixels: [0, 5],
        },
      ],
    });
    expect(sprite.palette.colors).toEqual(["#00000000", "#050000", "#000000"]);
    expect(warnings).toEqual([
      "The palette had 254 colours that no pixel uses; they were left out to make room for the colours the pixels need.",
    ]);
  });

  test("pixels outside the palette import as transparent, with a warning", () => {
    const { sprite, warnings } = decode({
      ...spec,
      transparentIndex: 0,
      layers: [{ name: "fg" }],
      cels: [
        {
          layer: 0,
          frame: 0,
          kind: "raw",
          width: 2,
          height: 1,
          pixels: [1, 9],
        },
      ],
    });
    expect([...(sprite.cels.get("L1:F1")?.pixels ?? [])].slice(0, 2)).toEqual([
      1, 0,
    ]);
    expect(warnings).toEqual([
      "Some pixels use colour numbers that are not in the palette; they were imported as transparent.",
    ]);
  });
});

test("a grayscale file stays grayscale, however few greys it uses", () => {
  const { sprite } = decode({
    width: 3,
    height: 1,
    depth: 16,
    frameDurations: [100],
    layers: [{ name: "grey" }],
    cels: [
      {
        layer: 0,
        frame: 0,
        kind: "compressed",
        width: 3,
        height: 1,
        pixels: [50, 255, 200, 128, 90, 0],
      },
    ],
  });
  expect(sprite.colorMode).toBe("grayscale");
  expectFrame(
    sprite,
    "F1",
    composite(3, 1, [
      {
        canvas: new Canvas(3, 1).draw(0, 0, 3, [
          [50, 50, 50, 255],
          [200, 200, 200, 128],
          CLEAR,
        ]),
      },
    ]),
  );
});

describe("linked cels", () => {
  const spec: AseSpec = {
    width: 2,
    height: 2,
    depth: 32,
    frameDurations: [100, 100, 100],
    layers: [{ name: "a" }],
    cels: [
      {
        layer: 0,
        frame: 0,
        kind: "compressed",
        x: 1,
        y: 1,
        width: 1,
        height: 1,
        pixels: GREEN,
      },
      { layer: 0, frame: 1, kind: "linked", linkFrame: 0 },
      { layer: 0, frame: 2, kind: "linked", linkFrame: 7 },
    ],
  };

  test("stay linked: they share one cel, so drawing on one draws on both", () => {
    const { sprite, warnings } = decode(spec);
    const first = sprite.cels.get("L1:F1");
    const second = sprite.cels.get("L1:F2");
    expect([...(second?.pixels ?? [])]).toEqual([0, 0, 0, 0xff00ff00]);
    expect(second).toBe(first);
    expect([...(sprite.cels.get("L1:F3")?.pixels ?? [])]).toEqual([0, 0, 0, 0]);
    expect(warnings).toEqual([
      'The linked cel on layer "a", frame 3 points at a cel that does not exist, so it was imported empty.',
    ]);
  });
});

describe("groups", () => {
  const spec: AseSpec = {
    width: 4,
    height: 1,
    depth: 32,
    flags: 3,
    frameDurations: [100],
    layers: [
      { name: "body", type: "group", opacity: 128 },
      { name: "arm", level: 1 },
      { name: "leg", level: 1 },
      { name: "hidden group", type: "group", visible: false },
      { name: "inner", type: "group", level: 1 },
      { name: "deep", level: 2 },
      { name: "top" },
    ],
    cels: [
      { layer: 1, frame: 0, kind: "raw", width: 1, height: 1, pixels: RED },
      {
        layer: 2,
        frame: 0,
        kind: "raw",
        x: 1,
        width: 1,
        height: 1,
        pixels: GREEN,
      },
      {
        layer: 5,
        frame: 0,
        kind: "raw",
        x: 2,
        width: 1,
        height: 1,
        pixels: BLUE,
      },
      {
        layer: 6,
        frame: 0,
        kind: "raw",
        x: 3,
        width: 1,
        height: 1,
        pixels: WHITE,
      },
    ],
  };

  test("groups are kept, each above its contents, with their visibility and opacity", () => {
    const { sprite, warnings } = decode(spec);
    expect(sprite.layers).toEqual([
      { id: "L1", name: "arm", visible: true, opacity: 1, parent: "L3" },
      { id: "L2", name: "leg", visible: true, opacity: 1, parent: "L3" },
      {
        id: "L3",
        name: "body",
        visible: true,
        opacity: 128 / 255,
        group: true,
        isolated: true,
      },
      { id: "L4", name: "deep", visible: true, opacity: 1, parent: "L5" },
      {
        id: "L5",
        name: "inner",
        visible: true,
        opacity: 1,
        group: true,
        isolated: true,
        parent: "L6",
      },
      {
        id: "L6",
        name: "hidden group",
        visible: false,
        opacity: 1,
        group: true,
        isolated: true,
      },
      { id: "L7", name: "top", visible: true, opacity: 1 },
    ]);
    expect(warnings).toEqual([]);
    expect(sprite.cels.has("L3:F1")).toBe(false);
    expectFrame(
      sprite,
      "F1",
      composite(4, 1, [
        { canvas: new Canvas(4, 1).set(0, 0, RED), opacity: 128 / 255 },
        { canvas: new Canvas(4, 1).set(1, 0, GREEN), opacity: 128 / 255 },
        { canvas: new Canvas(4, 1).set(3, 0, WHITE) },
      ]),
    );
  });

  test("group opacity and blend mode only count when the header says so", () => {
    const blended: AseSpec = {
      ...spec,
      layers: spec.layers.map((layer, index) =>
        index === 0 ? { ...layer, blendMode: 2 } : layer,
      ),
    };
    const { sprite, warnings } = decode({ ...blended, flags: 1 });
    expect(sprite.layers.map((layer) => layer.opacity)).toEqual([
      1, 1, 1, 1, 1, 1, 1,
    ]);
    expect(sprite.layers[2].blendMode).toBeUndefined();
    expect(warnings).toEqual([]);
    expect(decode(blended).sprite.layers[2].blendMode).toBe("screen");
  });

  const dot = (layer: number, pixels: Color) => ({
    layer,
    frame: 0,
    kind: "raw" as const,
    width: 1,
    height: 1,
    pixels,
  });

  test("where a faded group's layers overlap, only the top one shows", () => {
    const { sprite } = decode({
      width: 1,
      height: 1,
      depth: 32,
      flags: 3,
      frameDurations: [100],
      layers: [
        { name: "ground" },
        { name: "body", type: "group", opacity: 128 },
        { name: "under", level: 1 },
        { name: "over", level: 1 },
      ],
      cels: [dot(0, WHITE), dot(2, RED), dot(3, BLUE)],
    });
    // Half blue over white, with no red in it.
    expect([...flattenFrame(sprite, "F1")]).toEqual([127, 127, 255, 255]);
  });

  test("a blend mode inside a group reaches below it only when the header leaves groups out", () => {
    const multiplied: AseSpec = {
      width: 1,
      height: 1,
      depth: 32,
      frameDurations: [100],
      layers: [
        { name: "ground" },
        { name: "shade", type: "group" },
        { name: "tint", level: 1, blendMode: 1 },
      ],
      cels: [dot(0, RED), dot(2, BLUE)],
    };
    const separate = decode({ ...multiplied, flags: 3 }).sprite;
    const through = decode({ ...multiplied, flags: 1 }).sprite;
    expect([...flattenFrame(separate, "F1")]).toEqual(BLUE);
    expect([...flattenFrame(through, "F1")]).toEqual([0, 0, 0, 255]);
    // Saving keeps the difference.
    for (const sprite of [separate, through]) {
      const again = decodeAseprite(encodeAseprite(sprite), options).sprite;
      expect(again.layers).toEqual(sprite.layers);
      expect(flattenFrame(again, "F1")).toEqual(flattenFrame(sprite, "F1"));
    }
  });
});

test("tags keep their frames and directions; repeats, reverse ping-pong and name clashes are reported", () => {
  const { sprite, warnings } = decode({
    width: 1,
    height: 1,
    depth: 32,
    frameDurations: [100, 100, 100],
    layers: [{ name: "a" }],
    tags: [
      { name: "idle", from: 0, to: 1 },
      { name: "walk", from: 1, to: 2, direction: 1 },
      { name: "idle", from: 2, to: 2, direction: 2, repeat: 3 },
      { name: "", from: 0, to: 0 },
      { name: "far", from: 1, to: 9 },
      { name: "bounce", from: 0, to: 2, direction: 3 },
    ],
  });
  expect(sprite.tags).toEqual([
    { name: "idle", fromFrame: "F1", toFrame: "F2" },
    { name: "walk", fromFrame: "F2", toFrame: "F3", direction: "reverse" },
    {
      name: "idle 2",
      fromFrame: "F3",
      toFrame: "F3",
      direction: "pingpong",
    },
    { name: "Tag", fromFrame: "F1", toFrame: "F1" },
    { name: "far", fromFrame: "F2", toFrame: "F3" },
    { name: "bounce", fromFrame: "F1", toFrame: "F3", direction: "pingpong" },
  ]);
  expect(warnings).toEqual([
    'Tag "idle" repeats 3 times; Motif tags have no repeat count.',
    'Tag "bounce" plays reverse ping-pong; Motif has no reverse ping-pong, so it plays ping-pong.',
    'More than one tag was named "idle"; this one is now "idle 2".',
    'A tag had no name; it is now "Tag".',
  ]);
});

describe("tilemap layers", () => {
  const tile1 = [RED, GREEN, BLUE, WHITE];
  const tile2 = [GREEN, GREEN, CLEAR, BLUE];
  const X = 0x20000000;
  const Y = 0x40000000;
  const D = 0x80000000;
  const spec: AseSpec = {
    width: 6,
    height: 4,
    depth: 32,
    frameDurations: [100, 100],
    tilesets: [
      {
        id: 0,
        tileWidth: 2,
        tileHeight: 2,
        count: 3,
        pixels: [CLEAR, CLEAR, CLEAR, CLEAR, ...tile1, ...tile2].flat(),
      },
      { id: 1, tileWidth: 2, tileHeight: 2, count: 1 },
    ],
    layers: [
      { name: "map", type: "tilemap", tilesetId: 0 },
      { name: "elsewhere", type: "tilemap", tilesetId: 1 },
    ],
    cels: [
      {
        layer: 0,
        frame: 0,
        kind: "tilemap",
        width: 3,
        height: 2,
        tiles: [1, 1 | X, 2 | Y, 0, 1 | D, 1 | X | Y],
      },
      {
        layer: 0,
        frame: 1,
        kind: "tilemap",
        x: 2,
        y: 1,
        width: 1,
        height: 1,
        tiles: [2],
        bitsPerTile: 16,
      },
    ],
  };

  test("are drawn from their tileset, flips included", () => {
    const { sprite, warnings } = decode(spec);
    expect(sprite.layers.map((layer) => layer.name)).toEqual(["map"]);
    expect(warnings).toEqual([
      'Tilemap layer "elsewhere" was left out because its tileset is not stored in this file.',
    ]);
    const first = new Canvas(6, 4)
      .draw(0, 0, 2, [RED, GREEN, BLUE, WHITE])
      .draw(2, 0, 2, [GREEN, RED, WHITE, BLUE])
      .draw(4, 0, 2, [CLEAR, BLUE, GREEN, GREEN])
      .draw(2, 2, 2, [RED, BLUE, GREEN, WHITE])
      .draw(4, 2, 2, [WHITE, BLUE, GREEN, RED]);
    expectFrame(sprite, "F1", composite(6, 4, [{ canvas: first }]));
    const second = new Canvas(6, 4).draw(2, 1, 2, tile2);
    expectFrame(sprite, "F2", composite(6, 4, [{ canvas: second }]));
    // The layer stays a tilemap: its cels are cut into a tileset, flipped tiles apart.
    expect(sprite.layers[0].tileset).toBe("T1");
    expect(sprite.tilesets[0]).toMatchObject({ tileWidth: 2, tileHeight: 2 });
    const grid = sprite.tilemaps["L1:F1"];
    expect(grid.length).toBe(6);
    expect(grid[3]).toBe(0);
    expect(new Set(grid.filter((tile) => tile !== 0)).size).toBe(5);
  });
});

test("cel opacity folds into the layer when it is the same on every cel", () => {
  const dot = (layer: number, frame: number, opacity: number) => ({
    layer,
    frame,
    opacity,
    kind: "raw" as const,
    width: 1,
    height: 1,
    pixels: RED,
  });
  const { sprite, warnings } = decode({
    width: 1,
    height: 1,
    depth: 32,
    frameDurations: [100, 100],
    layers: [
      { name: "even", opacity: 128 },
      { name: "mixed" },
      { name: "ghost" },
    ],
    cels: [
      dot(0, 0, 128),
      dot(0, 1, 128),
      dot(1, 0, 255),
      dot(1, 1, 64),
      dot(2, 0, 0),
      dot(2, 1, 200),
    ],
  });
  expect(sprite.layers.map((layer) => layer.opacity)).toEqual([
    (128 / 255) * (128 / 255),
    1,
    200 / 255,
  ]);
  expect(sprite.cels.get("L3:F1")?.pixels[0]).toBe(0);
  expect(warnings).toEqual([
    'Layer "mixed" has cels with different opacities. Motif has no per-cel opacity, so those cels were imported at the layer\'s opacity.',
  ]);
});

test("blend modes and reference layers are kept; z-index and odd pixel ratios are reported", () => {
  const { sprite, warnings } = decode({
    width: 1,
    height: 1,
    depth: 32,
    pixelRatio: [2, 1],
    frameDurations: [100],
    layers: [
      { name: "mult", blendMode: 1 },
      { name: "ref", reference: true },
      { name: "z" },
    ],
    cels: [
      {
        layer: 2,
        frame: 0,
        kind: "raw",
        zIndex: 1,
        width: 1,
        height: 1,
        pixels: RED,
      },
    ],
  });
  expect(sprite.layers.map((layer) => layer.name)).toEqual([
    "mult",
    "ref",
    "z",
  ]);
  expect(sprite.layers[0].blendMode).toBe("multiply");
  expect(sprite.layers[1].reference).toBe(true);
  expect(warnings).toEqual([
    "The file uses 2:1 pixels; Motif pixels are square, so the sprite will look stretched or squashed.",
    'Layer "z" has cels that move above or below other layers on some frames (z-index). Motif keeps each layer at one depth, so they were imported in the layer\'s usual place.',
  ]);
});

test("a damaged cel imports empty with a warning", () => {
  const bytes = writeAseprite({
    width: 1,
    height: 1,
    depth: 32,
    frameDurations: [100],
    layers: [{ name: "a" }],
    cels: [
      {
        layer: 0,
        frame: 0,
        kind: "compressed",
        width: 1,
        height: 1,
        pixels: RED,
      },
    ],
  });
  // Corrupt the zlib stream at the end of the file.
  bytes.fill(0xff, bytes.length - 6);
  const { sprite, warnings } = decodeAseprite(bytes, options);
  expect(sprite.cels.get("L1:F1")?.pixels[0]).toBe(0);
  expect(warnings).toEqual([
    'The cel on layer "a", frame 1 is damaged and was imported empty.',
  ]);
});

test("a 32-bit file with more than 255 colours imports as an RGB sprite", () => {
  const width = 32;
  const height = 16;
  const colors: Color[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      colors.push([x * 8, y * 16, (x * y) % 256, 255]);
    }
  }
  const spec: AseSpec = {
    width,
    height,
    depth: 32,
    frameDurations: [100],
    layers: [{ name: "gradient" }],
    cels: [
      {
        layer: 0,
        frame: 0,
        kind: "compressed",
        width,
        height,
        pixels: colors.flat(),
      },
    ],
  };
  const { sprite, warnings } = decode(spec);
  expect(sprite.colorMode).toBe("rgb");
  expect(warnings).toEqual([]);
  const rendered = flattenFrame(sprite, "F1");
  colors.forEach((color, index) => {
    expect([...rendered.slice(index * 4, index * 4 + 4)]).toEqual(color);
  });
});

describe("colour mode and palette", () => {
  const spec: AseSpec = {
    width: 2,
    height: 1,
    depth: 32,
    frameDurations: [100],
    palettes: [
      {
        chunk: "new",
        colors: [
          [0, 0, 0],
          [255, 0, 0],
        ],
      },
    ],
    layers: [{ name: "a" }],
    cels: [
      {
        layer: 0,
        frame: 0,
        kind: "raw",
        width: 2,
        height: 1,
        pixels: [RED, GREEN].flat(),
      },
    ],
  };

  test("an RGBA file with few colours stays RGB, and its palette is saved as it was", () => {
    const { sprite, warnings } = decode(spec);
    expect(warnings).toEqual([]);
    expect(sprite.colorMode).toBe("rgb");
    expect(sprite.palette.colors).toEqual(["#00000000", "#000000", "#ff0000"]);
    const bytes = encodeAseprite(sprite);
    expect(bytes[12]).toBe(32);
    expect(bytes[32]).toBe(2); // palette size: the file's two colours, nothing added
    const again = decodeAseprite(bytes, options).sprite;
    expect(again.palette).toEqual(sprite.palette);
    expect(again.cels).toEqual(sprite.cels);
  });

  test("an RGBA palette too big for Motif is cut with a warning", () => {
    const { sprite, warnings } = decode({
      ...spec,
      palettes: [
        {
          chunk: "new",
          colors: Array.from({ length: 256 }, (_, index) => [index, 0, 0]),
        },
      ],
    });
    expect(sprite.palette.colors.length).toBe(256);
    expect(warnings).toEqual([
      "The palette had 256 colours; Motif keeps the first 255. The pixels keep their own colours.",
    ]);
  });

  test("an indexed file with more colours than a Motif palette opens as RGB, and says so", () => {
    const { sprite, warnings } = decode({
      width: 256,
      height: 1,
      depth: 8,
      frameDurations: [100],
      palettes: [
        {
          chunk: "new",
          colors: Array.from({ length: 256 }, (_, index) => [index, 0, 0]),
        },
      ],
      layers: [{ name: "bg", background: true }],
      cels: [
        {
          layer: 0,
          frame: 0,
          kind: "raw",
          width: 256,
          height: 1,
          pixels: Array.from({ length: 256 }, (_, index) => index),
        },
      ],
    });
    expect(sprite.colorMode).toBe("rgb");
    expect(warnings).toEqual([
      "The pixels use more than the 255 colours a Motif palette holds besides transparent, so the sprite was opened in RGB colour mode to keep them all.",
    ]);
  });
});

describe("user data", () => {
  // One map (key 0) with one property: "hp", a uint8 of 7.
  const properties = [
    1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 104, 112, 3, 0, 7,
  ];
  const propertiesBase64 = Buffer.from(properties).toString("base64");
  const spec: AseSpec = {
    width: 4,
    height: 2,
    depth: 32,
    flags: 3,
    frameDurations: [100, 100],
    palettes: [{ chunk: "new", colors: [[0, 0, 0]] }],
    userData: { text: "sprite" },
    tilesets: [
      {
        id: 0,
        tileWidth: 2,
        tileHeight: 2,
        count: 2,
        pixels: [CLEAR, CLEAR, CLEAR, CLEAR, RED, RED, RED, RED].flat(),
        userData: [{ text: "tiles" }, {}, {}],
      },
    ],
    layers: [
      { name: "group", type: "group", userData: { color: [1, 2, 3, 4] } },
      { name: "body", level: 1, userData: { text: "몸", properties } },
      { name: "map", type: "tilemap", tilesetId: 0 },
    ],
    tags: [
      { name: "idle", from: 0, to: 0 },
      { name: "walk", from: 0, to: 1 },
    ],
    tagUserData: [{}, { text: "loop", color: [9, 8, 7, 255] }],
    cels: [
      {
        layer: 1,
        frame: 0,
        kind: "raw",
        width: 1,
        height: 1,
        pixels: RED,
        userData: { text: "hit" },
      },
      {
        layer: 1,
        frame: 1,
        kind: "raw",
        width: 1,
        height: 1,
        pixels: CLEAR,
        userData: { text: "empty" },
      },
      {
        layer: 2,
        frame: 0,
        kind: "tilemap",
        width: 2,
        height: 1,
        tiles: [1, 0],
      },
      {
        layer: 2,
        frame: 1,
        kind: "tilemap",
        width: 2,
        height: 1,
        tiles: [0, 0],
        userData: { text: "no tiles" },
      },
    ],
  };

  const expectUserData = (sprite: ReturnType<typeof decode>["sprite"]) => {
    expect(sprite.userData).toEqual({ text: "sprite" });
    expect(sprite.tilesets[0].userData).toEqual({ text: "tiles" });
    expect(sprite.layers.map(({ name, userData }) => [name, userData])).toEqual(
      [
        ["body", { text: "몸", properties: propertiesBase64 }],
        ["group", { color: "#01020304" }],
        ["map", undefined],
      ],
    );
    expect(sprite.tags.map((tag) => tag.userData)).toEqual([
      undefined,
      { text: "loop", color: "#090807" },
    ]);
    expect(sprite.celUserData).toEqual({
      "L1:F1": { text: "hit" },
      "L1:F2": { text: "empty" },
      "L3:F2": { text: "no tiles" },
    });
  };

  test("is kept on everything that has it, and written back", () => {
    const { sprite, warnings } = decode(spec);
    expect(warnings).toEqual([]);
    expectUserData(sprite);
    const again = decodeAseprite(encodeAseprite(sprite), options);
    expect(again.warnings).toEqual([]);
    expectUserData(again.sprite);
    expect(again.sprite.cels).toEqual(sprite.cels);
  });

  test("the list of external files its properties refer to is kept", () => {
    const { sprite } = decode({ ...spec, noise: true });
    expect(sprite.externalFiles).toBeDefined();
    const again = decodeAseprite(encodeAseprite(sprite), options).sprite;
    expect(again.externalFiles).toBe(sprite.externalFiles as string);
  });

  test("a tag colour from before tags had user data is read", () => {
    const { sprite } = decode({
      ...spec,
      tags: [{ name: "idle", from: 0, to: 0, color: [255, 0, 0] }],
      tagUserData: [],
    });
    expect(sprite.tags[0].userData).toEqual({ color: "#ff0000" });
  });

  test("on single tiles it is left out with a warning", () => {
    const { warnings } = decode({
      ...spec,
      tilesets: spec.tilesets?.map((tileset) => ({
        ...tileset,
        userData: [{}, {}, { text: "wall" }],
      })),
    });
    expect(warnings).toEqual([
      "Tileset \"tiles\" has user data on single tiles. Motif keeps a tileset's user data but not its tiles', so that was left out.",
    ]);
  });

  test("damaged user data does not stop the file from opening", () => {
    const { sprite, warnings } = decode({
      ...spec,
      // A colour cut short.
      userData: { text: "sprite", color: [1] },
    });
    expect(sprite.userData).toBeUndefined();
    expect(warnings).toEqual(["Some user data is damaged and was left out."]);
  });
});

describe("layer flags and colour names", () => {
  const spec: AseSpec = {
    width: 2,
    height: 1,
    depth: 8,
    transparentIndex: 1,
    frameDurations: [100],
    palettes: [
      {
        chunk: "new",
        colors: [
          [255, 0, 0],
          [0, 0, 0],
          [0, 255, 0],
          [255, 0, 0],
        ],
        names: ["Blood", "Clear", "", "Rose"],
      },
    ],
    layers: [
      { name: "bg", background: true, flags: 4 },
      { name: "folder", type: "group", flags: 32 },
      { name: "locked", level: 1, editable: false },
      { name: "plain" },
    ],
    cels: [
      {
        layer: 0,
        frame: 0,
        kind: "raw",
        width: 2,
        height: 1,
        pixels: [0, 2],
      },
    ],
  };
  const flagsOf = (layers: { name: string; asepriteFlags?: number }[]) =>
    Object.fromEntries(
      layers.map((layer) => [layer.name, layer.asepriteFlags]),
    );
  const save = (sprite: ReturnType<typeof decode>["sprite"]) =>
    renderExport(sprite, { format: "aseprite", path: "a.aseprite" });

  test("background, locked and collapsed layers stay that way", () => {
    const { sprite } = decode(spec);
    const flags = {
      bg: 2 | 4 | 8,
      folder: 2 | 32,
      locked: 0,
      plain: undefined,
    };
    expect(flagsOf(sprite.layers)).toEqual(flags);
    const saved = save(sprite);
    expect(saved.summary).not.toContain("normal layer");
    const again = decodeAseprite(saved.files[0].bytes, options).sprite;
    expect(flagsOf(again.layers)).toEqual(flags);
    expect(flattenFrame(again, "F1")).toEqual(flattenFrame(sprite, "F1"));
  });

  test("a background with a hole in it, or moved up, is saved as a normal layer, and says so", () => {
    const holed = decode(spec).sprite;
    applyOps(holed, [
      {
        type: "set_pixels",
        target: { layer: "L1", frame: "F1" },
        pixels: [{ x: 0, y: 0, color: 0 }],
      },
    ]);
    const moved = decode(spec).sprite;
    applyOps(moved, [{ type: "move_layer", layer: "L1", index: 3 }]);
    for (const sprite of [holed, moved]) {
      const saved = save(sprite);
      expect(saved.summary).toContain('"bg" is written as a normal layer');
      const again = decodeAseprite(saved.files[0].bytes, options).sprite;
      expect(flagsOf(again.layers).bg).toBe(2 | 4);
    }
  });

  test("colour names follow their colours, repeated ones in order", () => {
    const { sprite } = decode(spec);
    const names = {
      "#00000000": ["Clear"],
      "#ff0000": ["Blood", "Rose"],
    };
    expect(sprite.colorNames).toEqual(names);
    const again = decodeAseprite(encodeAseprite(sprite), options).sprite;
    expect(again.colorNames).toEqual(names);
    expect(again.palette).toEqual(sprite.palette);
  });
});

describe("files Motif cannot take", () => {
  const small: AseSpec = {
    width: 2,
    height: 2,
    depth: 32,
    frameDurations: [100],
    layers: [{ name: "a" }],
  };

  test("say why", () => {
    expectError(
      { ...small, width: 2000, height: 10 },
      /2000x10 pixels.*1024x1024/,
    );
    expectError(new Uint8Array(200), /not an Aseprite file/);
    expectError(writeAseprite(small).slice(0, 140), /damaged or cut short/);
    expectError({ ...small, depth: 24 as 32 }, /24 bits per pixel/);
    expectError({ ...small, frameDurations: [] }, /no frames/);
    expectError(
      { ...small, frameDurations: Array.from({ length: 257 }, () => 100) },
      /257 frames.*at most 256/,
    );
    expectError(
      {
        ...small,
        layers: Array.from({ length: 65 }, (_, index) => ({
          name: `layer ${index}`,
        })),
      },
      /65 layers.*at most 64/,
    );
  });
});

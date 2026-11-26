import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MotifError } from "@motif/core";
import { strToU8, zipSync } from "fflate";
import {
  Canvas,
  type Color,
  composite,
  expectFrame,
} from "../import/test-support";
import { decodePxo } from "./decode";
import { type PxoCelSpec, type PxoSpec, writePxo } from "./test-writer";

const options = { id: "imported", name: "Hero" };
const decode = (spec: PxoSpec) => decodePxo(writePxo(spec), options);

const RED: Color = [255, 0, 0, 255];
const GREEN: Color = [0, 255, 0, 255];
const BLUE: Color = [0, 0, 255, 255];
const HALF_WHITE: Color = [255, 255, 255, 128];
const CLEAR: Color = [0, 0, 0, 0];

function cel(
  x: number,
  y: number,
  width: number,
  colors: Color[],
  extra: Partial<PxoCelSpec> = {},
): PxoCelSpec {
  return {
    x,
    y,
    width,
    height: colors.length / width,
    rgba: colors.flat(),
    ...extra,
  };
}

function expectError(bytes: Uint8Array, message: RegExp): void {
  let error: unknown;
  try {
    decodePxo(bytes, options);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(MotifError);
  expect((error as MotifError).message).toMatch(message);
}

describe("RGBA projects", () => {
  const spec: PxoSpec = {
    width: 4,
    height: 3,
    fps: 10,
    layers: [
      { name: "base" },
      { name: "in pass", parent: 2 },
      { name: "pass", type: 1, opacity: 0.5 },
      { name: "in blend", parent: 4 },
      { name: "blend", type: 1, blendMode: 0, opacity: 0.5 },
      { name: "hidden", visible: false },
    ],
    frames: [
      {
        cels: [
          cel(-1, 0, 3, [RED, GREEN, BLUE, BLUE, RED, GREEN]),
          cel(2, 1, 3, [HALF_WHITE, BLUE, RED, GREEN, CLEAR, RED]),
          undefined,
          cel(0, 2, 1, [GREEN]),
          undefined,
          cel(0, 0, 1, [BLUE]),
        ],
      },
      { duration: 2.5, cels: [cel(3, 2, 1, [BLUE])] },
    ],
    tags: [{ name: "run", from: 1, to: 2 }],
  };

  test("cels land at their offsets and groups flatten the way Pixelorama draws them", () => {
    const { sprite, warnings } = decode(spec);
    expect([sprite.id, sprite.name, sprite.width, sprite.height]).toEqual([
      "imported",
      "Hero",
      4,
      3,
    ]);
    expect(warnings).toEqual([]);
    // A pass-through group's opacity is not applied in Pixelorama; a blending group's is.
    expect(sprite.layers).toEqual([
      { id: "L1", name: "base", visible: true, opacity: 1 },
      { id: "L2", name: "pass/in pass", visible: true, opacity: 1 },
      { id: "L3", name: "blend/in blend", visible: true, opacity: 0.5 },
      { id: "L4", name: "hidden", visible: false, opacity: 1 },
    ]);
    expect(sprite.frames).toEqual([
      { id: "F1", durationMs: 100 },
      { id: "F2", durationMs: 250 },
    ]);
    expect(sprite.tags).toEqual([
      { name: "run", fromFrame: "F1", toFrame: "F2" },
    ]);
    expect(sprite.cels.size).toBe(8);
    expect([sprite.nextLayerNumber, sprite.nextFrameNumber]).toEqual([5, 3]);
    expectFrame(
      sprite,
      "F1",
      composite(4, 3, [
        {
          canvas: new Canvas(4, 3).draw(-1, 0, 3, [
            RED,
            GREEN,
            BLUE,
            BLUE,
            RED,
            GREEN,
          ]),
        },
        {
          canvas: new Canvas(4, 3).draw(2, 1, 3, [
            HALF_WHITE,
            BLUE,
            RED,
            GREEN,
            CLEAR,
            RED,
          ]),
        },
        { canvas: new Canvas(4, 3).set(0, 2, GREEN), opacity: 0.5 },
      ]),
    );
    expectFrame(
      sprite,
      "F2",
      composite(4, 3, [{ canvas: new Canvas(4, 3).set(3, 2, BLUE) }]),
    );
  });

  test("projects saved before version 8 store canvas-sized cels", () => {
    const old = decode({ ...spec, version: 7 }).sprite;
    const current = decode(spec).sprite;
    expect([...old.cels.keys()]).toEqual([...current.cels.keys()]);
    for (const [key, value] of current.cels) {
      expect(old.cels.get(key)?.pixels).toEqual(value.pixels);
    }
  });

  test("frame durations default to 6 fps", () => {
    const { sprite } = decode({ ...spec, fps: undefined });
    expect(sprite.frames.map((frame) => frame.durationMs)).toEqual([167, 417]);
  });
});

test("indexed projects keep the order of the project palette", () => {
  const { sprite, warnings } = decode({
    width: 2,
    height: 1,
    colorMode: -1,
    layers: [{ name: "a" }],
    frames: [{ cels: [cel(0, 0, 2, [[64, 128, 255, 255], RED])] }],
    palette: {
      name: "Mine",
      colors: [
        [255, 0, 0, 255],
        [0, 0, 0, 255],
        [64, 128, 255, 255],
      ],
    },
  });
  expect(warnings).toEqual([]);
  expect(sprite.palette.colors).toEqual([
    "#00000000",
    "#ff0000",
    "#000000",
    "#4080ff",
  ]);
  expect([...(sprite.cels.get("L1:F1")?.pixels ?? [])]).toEqual([3, 1]);
});

test("3D and audio layers are left out; tilemap layers are read from their image", () => {
  const { sprite, warnings } = decode({
    width: 2,
    height: 1,
    layers: [
      { name: "scene", type: 2 },
      { name: "map", type: 3 },
      { name: "music", type: 4 },
    ],
    frames: [{ cels: [undefined, cel(1, 0, 1, [GREEN]), undefined] }],
  });
  expect(sprite.layers.map((layer) => layer.name)).toEqual(["map"]);
  expect(warnings).toEqual([
    '3D layer "scene" was left out; Motif has no 3D layers.',
    'Audio layer "music" was left out; Motif sprites have no sound.',
  ]);
  expectFrame(
    sprite,
    "F1",
    composite(2, 1, [{ canvas: new Canvas(2, 1).set(1, 0, GREEN) }]),
  );
});

test("effects, clipping masks, blend modes, animated opacity and z-index are reported", () => {
  const { sprite, warnings } = decode({
    width: 1,
    height: 1,
    layers: [
      {
        name: "fx",
        effects: [{ name: "Outline" }, { name: "Off", enabled: false }],
      },
      { name: "clip", clippingMask: true },
      { name: "screen", blendMode: 7 },
      { name: "fading", opacityKeyframes: true, opacity: 0.8 },
      { name: "group", type: 1, blendMode: 3 },
      { name: "z" },
    ],
    frames: [
      {
        cels: [
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          cel(0, 0, 1, [RED], { zIndex: -1, opacity: 0.5 }),
        ],
      },
    ],
  });
  expect(sprite.layers.map((layer) => [layer.name, layer.opacity])).toEqual([
    ["fx", 1],
    ["clip", 1],
    ["screen", 1],
    ["fading", 0.8],
    ["z", 0.5],
  ]);
  expect(warnings).toEqual([
    'Layer "fx" has layer effects (Outline); Motif has no layer effects, so it was imported without them.',
    'Layer "clip" is a clipping mask in Pixelorama; Motif has no clipping masks, so it was imported as an ordinary layer.',
    'Layer "screen" uses the Screen blend mode; Motif only blends normally, so it was imported with normal blending.',
    'Layer "fading" changes opacity over time; Motif layer opacity does not animate, so it was imported at its base opacity.',
    'Group "group" uses the Multiply blend mode; Motif only blends normally, so it was imported with normal blending.',
    'Layer "z" has cels that move above or below other layers on some frames (z-index). Motif keeps each layer at one depth, so they were imported in the layer\'s usual place.',
  ]);
});

describe("files Motif cannot take", () => {
  test("say why", () => {
    expectError(
      strToU8("GCPF old binary project"),
      /before 1\.0.*Pixelorama 1\.0 or newer/,
    );
    expectError(zipSync({ mimetype: strToU8("x") }), /damaged/);
    expectError(zipSync({ "data.json": strToU8("{not json") }), /damaged/);
    expectError(
      writePxo({
        width: 1500,
        height: 20,
        layers: [{ name: "a" }],
        frames: [{ cels: [undefined] }],
      }),
      /1500x20 pixels.*1024x1024/,
    );
    expectError(
      writePxo({
        width: 2,
        height: 2,
        colorMode: 11,
        layers: [{ name: "a" }],
        frames: [{ cels: [undefined] }],
      }),
      /format Motif cannot read/,
    );
  });

  test("a missing cel image imports empty with a warning", () => {
    const { sprite, warnings } = decodePxo(
      zipSync({
        "data.json": strToU8(
          JSON.stringify({
            pxo_version: 8,
            size_x: 1,
            size_y: 1,
            color_mode: 5,
            layers: [{ name: "a", type: 0 }],
            frames: [
              {
                duration: 1,
                cels: [{ opacity: 1, image_size: "Vector2i(1, 1)" }],
              },
            ],
          }),
        ),
      }),
      options,
    );
    expect(sprite.cels.get("L1:F1")?.pixels[0]).toBe(0);
    expect(warnings).toEqual([
      'The cel on layer "a", frame 1 is missing or damaged and was imported empty.',
    ]);
  });
});

describe("example projects from the Pixelorama repository", () => {
  const fixture = (name: string) =>
    new Uint8Array(
      readFileSync(
        join(import.meta.dir, "../../test-fixtures/pixelorama", name),
      ),
    );

  test("animated_layer_effect.pxo", () => {
    const { sprite, warnings } = decodePxo(
      fixture("animated_layer_effect.pxo"),
      options,
    );
    expect([sprite.width, sprite.height]).toEqual([64, 64]);
    expect(sprite.layers.length).toBe(1);
    expect(sprite.frames.length).toBe(6);
    expect(sprite.frames[0].durationMs).toBe(167);
    expect(
      [...(sprite.cels.get("L1:F1")?.pixels ?? [])].some((pixel) => pixel > 0),
    ).toBe(true);
    expect(warnings).toEqual([
      'Layer "Layer 1" has layer effects (Offset & Scale, Outline); Motif has no layer effects, so it was imported without them.',
    ]);
  });

  test("tilemap_with_autotiling.pxo", () => {
    const { sprite, warnings } = decodePxo(
      fixture("tilemap_with_autotiling.pxo"),
      options,
    );
    expect([sprite.width, sprite.height]).toEqual([208, 64]);
    expect(sprite.layers.map((layer) => layer.name)).toEqual(["Tilemap 2"]);
    expect(sprite.frames.length).toBe(1);
    expect(sprite.palette.colors.length).toBeGreaterThan(1);
    expect(warnings).toEqual([]);
  });

  test("3d_layer_drawing.pxo", () => {
    const { sprite, warnings } = decodePxo(
      fixture("3d_layer_drawing.pxo"),
      options,
    );
    expect([sprite.width, sprite.height]).toEqual([640, 640]);
    expect(sprite.layers.map((layer) => layer.name)).toEqual(["Layer 1"]);
    expect(sprite.frames.length).toBe(3);
    expect(warnings).toEqual([
      '3D layer "Layer 2" was left out; Motif has no 3D layers.',
    ]);
  });
});

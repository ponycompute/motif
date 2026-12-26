import { describe, expect, test } from "bun:test";
import { flattenFrame } from "../compose/flatten";
import { forcePatch } from "../history/force-patch";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { colorModeOps, colorsLostToIndexed } from "../ops/color-mode-ops";
import { deserializeSprite, serializeSprite } from "../serialize/sprite-json";
import { testSprite } from "../test-support";
import { formatSpriteGrid, gridForSprite } from "../text-grid/sprite-grid";
import {
  convertPixels,
  nearestPaletteIndex,
  packHex,
  packRgba,
  rgbaToHex,
  toGray,
  unpackRgba,
} from "./color-mode";
import { celKey, createSprite, getCel, type Sprite } from "./sprite";

const F1 = { layer: "L1", frame: "F1" };
const RED = packRgba(255, 0, 0);
const TEAL = packRgba(0, 128, 128);

function rgbSprite(mode: "rgb" | "grayscale" = "rgb"): Sprite {
  return createSprite({
    id: "s",
    name: "rgb",
    width: 4,
    height: 2,
    palette: ["#ff0000", "#00ff00"],
    colorMode: mode,
  });
}

describe("colour words", () => {
  test("pack and unpack are inverse, and alpha 0 is always 0", () => {
    expect(unpackRgba(packRgba(1, 2, 3, 4))).toEqual({
      r: 1,
      g: 2,
      b: 3,
      a: 4,
    });
    expect(packRgba(9, 9, 9, 0)).toBe(0);
    expect(packHex("#ff000080")).toBe(packRgba(255, 0, 0, 128));
    expect(rgbaToHex(packRgba(0x12, 0x34, 0x56))).toBe("#123456");
    expect(rgbaToHex(packRgba(0x12, 0x34, 0x56, 0x78))).toBe("#12345678");
  });

  test("grey keeps alpha and has equal channels", () => {
    const { r, g, b, a } = unpackRgba(toGray(packRgba(200, 100, 50, 77)));
    expect(r).toBe(g);
    expect(g).toBe(b);
    expect(a).toBe(77);
  });

  test("the nearest palette colour, with transparent for faint colours", () => {
    const palette = ["#000000", "#ff0000", "#0000ff"];
    expect(nearestPaletteIndex(palette, packRgba(250, 10, 0))).toBe(1);
    expect(nearestPaletteIndex(palette, packRgba(0, 0, 200))).toBe(2);
    expect(nearestPaletteIndex(palette, packRgba(255, 0, 0, 3))).toBe(0);
  });

  test("indexed to rgb and back keeps palette colours", () => {
    const palette = ["#000000", "#ff0000", "#00ff00"];
    const indices = Uint8Array.from([0, 1, 2, 1]);
    const words = convertPixels(indices, "indexed", "rgb", palette);
    expect([...words]).toEqual([0, RED, packRgba(0, 255, 0), RED]);
    expect(convertPixels(words, "rgb", "indexed", palette)).toEqual(indices);
  });
});

describe("drawing in rgb and grayscale", () => {
  test("ops take colour words in rgb sprites", () => {
    const sprite = rgbSprite();
    applyOps(sprite, [
      { type: "set_pixels", target: F1, pixels: [{ x: 0, y: 0, color: TEAL }] },
      {
        type: "rect",
        target: F1,
        rect: { x: 1, y: 0, width: 2, height: 2 },
        color: RED,
        filled: true,
      },
    ]);
    const pixels = getCel(sprite, F1).pixels;
    expect(pixels).toBeInstanceOf(Uint32Array);
    expect([...pixels]).toEqual([TEAL, RED, RED, 0, 0, RED, RED, 0]);
    const rendered = flattenFrame(sprite, "F1");
    expect([...rendered.slice(0, 4)]).toEqual([0, 128, 128, 255]);
  });

  test("grayscale sprites keep every colour grey", () => {
    const sprite = rgbSprite("grayscale");
    applyOps(sprite, [
      { type: "set_pixels", target: F1, pixels: [{ x: 0, y: 0, color: RED }] },
    ]);
    expect(getCel(sprite, F1).pixels[0]).toBe(toGray(RED));
  });

  test("a palette-index grid paints the swatch colours", () => {
    const sprite = rgbSprite();
    const grid = gridForSprite(sprite, {
      width: 2,
      height: 1,
      pixels: Uint8Array.from([1, 2]),
    });
    expect([...grid.pixels]).toEqual([RED, packRgba(0, 255, 0)]);
  });

  test("the text grid shows swatches by index and other colours in a legend", () => {
    const sprite = rgbSprite();
    applyOps(sprite, [
      {
        type: "set_pixels",
        target: F1,
        pixels: [
          { x: 0, y: 0, color: RED },
          { x: 1, y: 0, color: TEAL },
        ],
      },
    ]);
    const text = formatSpriteGrid(
      sprite,
      { width: 4, height: 2, pixels: getCel(sprite, F1).pixels },
      { x: 0, y: 0 },
    );
    expect(text).toContain("#008080");
    expect(text.split("\n").some((line) => line.startsWith("1"))).toBe(true);
  });
});

describe("switching colour mode", () => {
  test("to rgb keeps the picture and links, and undo brings back indices", () => {
    const sprite = testSprite(2, 2);
    applyOps(sprite, [
      { type: "set_pixels", target: F1, pixels: [{ x: 0, y: 0, color: 2 }] },
      { type: "add_frame" },
      { type: "link_cels", layer: "L1", frames: ["F1", "F2"] },
    ]);
    const before = flattenFrame(sprite, "F1");
    const patches = applyOps(sprite, colorModeOps(sprite, "rgb"));
    expect(sprite.colorMode).toBe("rgb");
    expect(flattenFrame(sprite, "F1")).toEqual(before);
    const k1 = celKey(F1);
    const k2 = celKey({ layer: "L1", frame: "F2" });
    expect(sprite.cels.get(k1)).toBe(sprite.cels.get(k2));
    expect(sprite.cels.get(k1)?.pixels).toBeInstanceOf(Uint32Array);

    revertPatches(sprite, patches);
    expect(sprite.colorMode).toBe("indexed");
    expect(sprite.cels.get(k1)?.pixels).toEqual(Uint8Array.from([2, 0, 0, 0]));
    expect(sprite.cels.get(k1)).toBe(sprite.cels.get(k2));
    for (const patch of patches) {
      forcePatch(sprite, patch, "after");
    }
    expect(sprite.colorMode).toBe("rgb");
  });

  test("to indexed adds the colours in use to the palette first", () => {
    const sprite = rgbSprite();
    applyOps(sprite, [
      {
        type: "set_pixels",
        target: F1,
        pixels: [
          { x: 0, y: 0, color: RED },
          { x: 1, y: 0, color: TEAL },
        ],
      },
    ]);
    expect(colorsLostToIndexed(sprite)).toBe(0);
    const before = flattenFrame(sprite, "F1");
    applyOps(sprite, colorModeOps(sprite, "indexed"));
    expect(sprite.colorMode).toBe("indexed");
    expect(sprite.palette.colors).toContain("#008080");
    expect(flattenFrame(sprite, "F1")).toEqual(before);
  });

  test("serialises and reads back", () => {
    const sprite = rgbSprite();
    applyOps(sprite, [
      { type: "set_pixels", target: F1, pixels: [{ x: 3, y: 1, color: TEAL }] },
    ]);
    const copy = deserializeSprite(
      JSON.parse(JSON.stringify(serializeSprite(sprite))),
    );
    expect(copy.colorMode).toBe("rgb");
    expect(getCel(copy, F1).pixels).toEqual(getCel(sprite, F1).pixels);
    expect(serializeSprite(testSprite(1, 1))).not.toHaveProperty("colorMode");
  });
});

describe("undo across colour modes and palettes", () => {
  const dot = (color: number) => ({
    type: "set_pixels" as const,
    target: { layer: "L1", frame: "F1" },
    pixels: [{ x: 0, y: 0, color }],
  });

  test("an edit from before a conversion is left alone, not written as another kind of colour", () => {
    const sprite = testSprite(2, 1);
    applyOps(sprite, [dot(1)]);
    const recolour = applyOps(sprite, [dot(2)]);
    applyOps(sprite, colorModeOps(sprite, "rgb"));
    const before = [...(sprite.cels.get("L1:F1")?.pixels ?? [])];
    expect(revertPatches(sprite, recolour).skippedPixels).toBe(1);
    expect([...(sprite.cels.get("L1:F1")?.pixels ?? [])]).toEqual(before);
  });

  test("undoing a conversion refuses to throw away what was drawn since", () => {
    const sprite = testSprite(2, 1);
    const converted = applyOps(sprite, colorModeOps(sprite, "rgb"));
    applyOps(sprite, [dot(packHex("#00ff00"))]);
    expect(() => revertPatches(sprite, converted)).toThrow(/would lose them/);
    expect(sprite.colorMode).toBe("rgb");
  });

  test("undoing an edit never brings back an index the palette no longer has", () => {
    const sprite = testSprite(2, 1);
    applyOps(sprite, [dot(3)]);
    const erased = applyOps(sprite, [dot(0)]);
    applyOps(sprite, [{ type: "set_palette", colors: ["#111111"] }]);
    revertPatches(sprite, erased);
    expect(sprite.cels.get("L1:F1")?.pixels[0]).toBe(0);
    expect(() => flattenFrame(sprite, "F1")).not.toThrow();
  });
});

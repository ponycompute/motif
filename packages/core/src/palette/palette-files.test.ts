import { describe, expect, test } from "bun:test";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { testSprite } from "../test-support";
import {
  formatPaletteFile,
  PALETTE_PRESETS,
  paletteFormatOf,
  parsePaletteFile,
} from "./palette-files";

const colors = ["#000000", "#ff8000", "#12345680"];

describe("palette files", () => {
  test("every format reads back what it wrote", () => {
    for (const format of ["gpl", "pal", "hex"] as const) {
      const text = formatPaletteFile(colors, format);
      const expected =
        format === "gpl" ? ["#000000", "#ff8000", "#123456"] : colors;
      expect(parsePaletteFile(text, format)).toEqual(expected);
    }
  });

  test("reads files written by other programs", () => {
    expect(
      parsePaletteFile(
        "GIMP Palette\nName: Test\nColumns: 4\n# comment\n255   0   0\tRed\n  0 255   0 Green\n",
        "gpl",
      ),
    ).toEqual(["#ff0000", "#00ff00"]);
    expect(
      parsePaletteFile("JASC-PAL\r\n0100\r\n2\r\n1 2 3\r\n4 5 6\r\n", "pal"),
    ).toEqual(["#010203", "#040506"]);
    expect(parsePaletteFile("FF0000\n#00ff00\n\n", "hex")).toEqual([
      "#ff0000",
      "#00ff00",
    ]);
  });

  test("refuses what is not a palette", () => {
    expect(() => parsePaletteFile("hello", "gpl")).toThrow();
    expect(() =>
      parsePaletteFile("JASC-PAL\n0100\n1\n300 0 0\n", "pal"),
    ).toThrow();
    expect(() => parsePaletteFile("zzz", "hex")).toThrow();
    expect(() => parsePaletteFile("\n", "hex")).toThrow();
  });

  test("formats by extension", () => {
    expect(paletteFormatOf("Sweetie.GPL")).toBe("gpl");
    expect(paletteFormatOf("a.pal")).toBe("pal");
    expect(paletteFormatOf("a.hex")).toBe("hex");
    expect(paletteFormatOf("a.png")).toBeNull();
  });

  test("presets fit in a palette", () => {
    for (const preset of PALETTE_PRESETS) {
      expect(preset.colors.length).toBeGreaterThan(0);
      expect(preset.colors.length).toBeLessThanOrEqual(255);
    }
  });
});

describe("set_palette", () => {
  test("replaces the palette and reverts", () => {
    const sprite = testSprite(2, 1);
    const before = [...sprite.palette.colors];
    const patches = applyOps(sprite, [
      {
        type: "set_palette",
        colors: ["#111111", "#222222", "#333333", "#444444"],
      },
    ]);
    expect(sprite.palette.colors).toEqual([
      "#00000000",
      "#111111",
      "#222222",
      "#333333",
      "#444444",
    ]);
    revertPatches(sprite, patches);
    expect(sprite.palette.colors).toEqual(before);
  });

  test("refuses to drop an index that pixels use", () => {
    const sprite = testSprite(2, 1);
    applyOps(sprite, [
      {
        type: "set_pixels",
        target: { layer: "L1", frame: "F1" },
        pixels: [{ x: 0, y: 0, color: 3 }],
      },
    ]);
    expect(() =>
      applyOps(sprite, [{ type: "set_palette", colors: ["#111111"] }]),
    ).toThrow(/index 3/);
    applyOps(sprite, [
      { type: "set_palette", colors: ["#111111", "#222222", "#333333"] },
    ]);
    expect(sprite.palette.colors).toHaveLength(4);
  });
});

test("reads the alpha column of a .gpl palette saved with Aseprite's RGBA header", () => {
  const text =
    "GIMP Palette\nChannels: RGBA\n#\n255 128 0 255 Orange\n18 52 86 128 Glass\n";
  expect(parsePaletteFile(text, "gpl")).toEqual(["#ff8000", "#12345680"]);
});

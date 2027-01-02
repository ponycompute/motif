import { expect, test } from "bun:test";
import { applyOps } from "../history/transaction";
import { adjustColor } from "../palette/adjust-color";
import { packHex, rgbaToHex } from "../sprite/color-mode";
import { createSprite, getCel, MAX_PALETTE_SIZE } from "../sprite/sprite";
import { rows, TARGET, testSprite } from "../test-support";
import { adjustPaletteOps, adjustPixelOps } from "./adjust-color-ops";

const adjust = (hex: string, change: Parameters<typeof adjustColor>[1]) =>
  rgbaToHex(adjustColor(packHex(hex), change));

test("hue turns around the colour wheel and keeps alpha", () => {
  expect(adjust("#ff0000", { hue: 120 })).toBe("#00ff00");
  expect(adjust("#ff0000", { hue: -120 })).toBe("#0000ff");
  expect(adjust("#ff000080", { hue: 480 })).toBe("#00ff0080");
  expect(adjust("#808080", { hue: 90, saturation: 100 })).toBe("#808080");
});

test("saturation and lightness reach grey, black and white", () => {
  expect(adjust("#ff0000", { saturation: -100 })).toBe("#808080");
  expect(adjust("#b13e53", { lightness: -100 })).toBe("#000000");
  expect(adjust("#b13e53", { lightness: 100 })).toBe("#ffffff");
});

test("no change, or a full turn, leaves every colour exactly as it was", () => {
  for (let step = 0; step < 4096; step++) {
    const color = (0xff000000 | (step * 4099)) >>> 0;
    expect(adjustColor(color, { hue: 360 })).toBe(color);
  }
});

test("adjusting the palette can be limited to some colours", () => {
  const sprite = testSprite();
  expect(adjustPaletteOps(sprite, { saturation: -100 }, new Set([2]))).toEqual([
    { type: "set_palette_color", index: 2, color: "#787878" },
  ]);
  expect(adjustPaletteOps(sprite, { hue: 30 })).toHaveLength(3);
});

test("adjusting pixels adds the missing colours and leaves the rest of the drawing", () => {
  const sprite = testSprite(4, 1);
  applyOps(sprite, [
    {
      type: "rect",
      target: TARGET,
      rect: { x: 0, y: 0, width: 3, height: 1 },
      color: 2,
      filled: true,
    },
  ]);
  const { ops, added } = adjustPixelOps(
    sprite,
    [TARGET],
    { saturation: -100 },
    { region: { x: 0, y: 0, width: 2, height: 1 } },
  );
  expect(added).toEqual(["#787878"]);
  applyOps(sprite, ops);
  expect(rows(sprite)).toEqual(["442."]);
  expect(sprite.palette.colors[2]).toBe("#b13e53");
  // A colour the palette already has is used, not added twice.
  const again = adjustPixelOps(sprite, [TARGET], { saturation: -100 });
  expect(again.added).toEqual([]);
  applyOps(sprite, again.ops);
  expect(rows(sprite)).toEqual(["444."]);
});

test("with a full palette the nearest colour is used", () => {
  const sprite = createSprite({
    id: "full",
    name: "full",
    width: 1,
    height: 1,
    palette: Array.from(
      { length: MAX_PALETTE_SIZE - 1 },
      (_, index) => `#ff00${index.toString(16).padStart(2, "0")}`,
    ),
  });
  applyOps(sprite, [
    { type: "set_pixels", target: TARGET, pixels: [{ x: 0, y: 0, color: 1 }] },
  ]);
  const result = adjustPixelOps(sprite, [TARGET], { lightness: -10 });
  expect(result).toMatchObject({ added: [], approximated: 1 });
});

test("rgb pixels change themselves, and adjusting the palette is refused", () => {
  const sprite = testSprite(2, 1);
  applyOps(sprite, [
    { type: "set_color_mode", mode: "rgb" },
    {
      type: "set_pixels",
      target: TARGET,
      pixels: [{ x: 0, y: 0, color: packHex("#ff0000") }],
    },
  ]);
  expect(() => adjustPaletteOps(sprite, { hue: 120 })).toThrow("rgb");
  applyOps(sprite, adjustPixelOps(sprite, [TARGET], { hue: 120 }).ops);
  expect(getCel(sprite, TARGET).pixels[0]).toBe(packHex("#00ff00"));
  expect(getCel(sprite, TARGET).pixels[1]).toBe(0);
});

test("several cels share the colours that are added", () => {
  const sprite = testSprite(2, 1);
  const second = { layer: "L1", frame: "F2" };
  applyOps(sprite, [
    { type: "add_frame" },
    { type: "set_pixels", target: TARGET, pixels: [{ x: 0, y: 0, color: 2 }] },
    { type: "set_pixels", target: second, pixels: [{ x: 1, y: 0, color: 2 }] },
  ]);
  const { ops, added } = adjustPixelOps(sprite, [TARGET, second], {
    saturation: -100,
  });
  expect(added).toHaveLength(1);
  applyOps(sprite, ops);
  expect([...getCel(sprite, TARGET).pixels]).toEqual([4, 0]);
  expect([...getCel(sprite, second).pixels]).toEqual([0, 4]);
});

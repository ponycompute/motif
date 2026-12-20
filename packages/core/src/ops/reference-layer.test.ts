import { expect, test } from "bun:test";
import { analyzeFrame } from "../analyze/analyze";
import { flattenFrame } from "../compose/flatten";
import { applyOps } from "../history/transaction";
import { packRgba } from "../sprite/color-mode";
import { createSprite } from "../sprite/sprite";
import { testSprite } from "../test-support";
import { fitImage, referenceLayerOps } from "./reference-image";

test("reference layers show only when asked, and stay out of analysis", () => {
  const sprite = testSprite(1, 1);
  applyOps(sprite, [
    { type: "add_layer", name: "ref", reference: true },
    {
      type: "set_pixels",
      target: { layer: "L2", frame: "F1" },
      pixels: [{ x: 0, y: 0, color: 2 }],
    },
  ]);
  expect(sprite.layers[1].reference).toBe(true);
  expect([...flattenFrame(sprite, "F1")]).toEqual([0, 0, 0, 0]);
  expect([
    ...flattenFrame(sprite, "F1", undefined, { includeReference: true }),
  ]).toEqual([0xb1, 0x3e, 0x53, 255]);
  expect(analyzeFrame(sprite, "F1").colors).toEqual([]);
  applyOps(sprite, [{ type: "update_layer", layer: "L2", reference: false }]);
  expect(sprite.layers[1].reference).toBeUndefined();
  expect([...flattenFrame(sprite, "F1")]).toEqual([0xb1, 0x3e, 0x53, 255]);
});

test("a group cannot be a reference layer", () => {
  const sprite = testSprite(1, 1);
  applyOps(sprite, [{ type: "add_layer", group: true }]);
  expect(() =>
    applyOps(sprite, [{ type: "update_layer", layer: "L2", reference: true }]),
  ).toThrow(/group cannot be a reference/);
});

test("an image is fitted to the canvas, keeping its shape and centred", () => {
  // 4x2 image: left half red, right half blue.
  const rgba = new Uint8ClampedArray(4 * 2 * 4);
  for (let index = 0; index < 8; index++) {
    rgba.set(index % 4 < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], index * 4);
  }
  const { rgba: fitted, rect } = fitImage({ width: 4, height: 2, rgba }, 2, 2);
  expect(rect).toEqual({ x: 0, y: 0, w: 2, h: 1 });
  expect([...fitted.slice(0, 8)]).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
  expect([...fitted.slice(8)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
});

test("a reference image becomes a linked reference layer in the sprite's colours", () => {
  const rgb = createSprite({
    id: "s",
    name: "s",
    width: 1,
    height: 1,
    palette: ["#000000"],
    colorMode: "rgb",
  });
  applyOps(rgb, [{ type: "add_frame" }]);
  const image = {
    width: 1,
    height: 1,
    rgba: Uint8ClampedArray.from([10, 200, 30, 255]),
  };
  applyOps(rgb, referenceLayerOps(rgb, image, "photo"));
  expect(rgb.layers[1]).toMatchObject({ name: "photo", reference: true });
  expect(rgb.cels.get("L2:F1")?.pixels[0]).toBe(packRgba(10, 200, 30));
  expect(rgb.cels.get("L2:F2")).toBe(rgb.cels.get("L2:F1"));

  const indexed = testSprite(1, 1);
  applyOps(indexed, referenceLayerOps(indexed, image));
  // The nearest of the test palette's colours.
  expect(indexed.cels.get("L2:F1")?.pixels[0]).toBeGreaterThan(0);
});

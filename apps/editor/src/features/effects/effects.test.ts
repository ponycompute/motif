import { expect, test } from "bun:test";
import { applyOps, celKey, createSprite, type Sprite } from "@motif/core";
import { runEffect } from "./effects";

const TARGET = { layer: "L1", frame: "F1" };

/** Two red pixels with a white one between them, in a row with room around it. */
function sample(): Sprite {
  const sprite = createSprite({
    id: "s",
    name: "s",
    width: 5,
    height: 3,
    palette: ["#ff0000", "#ffffff"],
  });
  applyOps(sprite, [
    {
      type: "set_pixels",
      target: TARGET,
      pixels: [1, 2, 1].map((color, index) => ({ x: index + 1, y: 1, color })),
    },
  ]);
  return sprite;
}

const middleRow = (sprite: Sprite): number[] =>
  Array.from(sprite.cels.get(celKey(TARGET))?.pixels.slice(5, 10) ?? []);

const HUE = { kind: "adjust", hue: 120, saturation: 0, lightness: 0 } as const;

test("the preview shows what applying the ops gives, and leaves the sprite alone", () => {
  for (const draft of [
    { kind: "outline", color: 2, placement: "outside", corners: false },
    { ...HUE, scope: "palette" },
    { ...HUE, scope: "pixels" },
  ] as const) {
    const sprite = sample();
    const { ops, preview } = runEffect(sprite, [TARGET], undefined, draft);
    expect(middleRow(sprite)).toEqual([0, 1, 2, 1, 0]);
    expect(sprite.palette.colors).toHaveLength(3);
    applyOps(sprite, ops);
    expect(preview.palette).toEqual(sprite.palette);
    expect(preview.cels.get(celKey(TARGET))?.pixels).toEqual(
      sprite.cels.get(celKey(TARGET))?.pixels as Uint8Array,
    );
  }
});

test("an outline goes around the selected pixels, even just past the selection", () => {
  const { preview } = runEffect(
    sample(),
    [TARGET],
    { x: 1, y: 1, width: 1, height: 1 },
    { kind: "outline", color: 2, placement: "outside", corners: false },
  );
  expect(middleRow(preview)).toEqual([2, 1, 2, 1, 0]);
});

test("with a selection only its colours, or only its pixels, change", () => {
  const region = { x: 3, y: 1, width: 1, height: 1 };
  const everywhere = runEffect(sample(), [TARGET], region, {
    ...HUE,
    scope: "palette",
  });
  expect(everywhere.ops).toEqual([
    { type: "set_palette_color", index: 1, color: "#00ff00" },
  ]);
  const here = runEffect(sample(), [TARGET], region, {
    ...HUE,
    scope: "pixels",
  });
  expect(here).toMatchObject({ added: 1, label: "Hue +120°" });
  expect(middleRow(here.preview)).toEqual([0, 1, 2, 3, 0]);
});

test("the preview changes linked cels too", () => {
  const sprite = sample();
  applyOps(sprite, [{ type: "add_frame", copyOf: "F1", linked: true }]);
  const { preview } = runEffect(sprite, [TARGET], undefined, {
    ...HUE,
    scope: "pixels",
  });
  expect(preview.cels.get("L1:F2")?.pixels).toEqual(
    preview.cels.get("L1:F1")?.pixels as Uint8Array,
  );
});

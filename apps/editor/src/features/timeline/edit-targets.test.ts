import { expect, test } from "bun:test";
import { applyOps, celKey, createSprite, type Sprite } from "@motif/core";
import { runEffect } from "../effects/effects";
import {
  floatingStrokes,
  liftFloating,
  transformFloating,
} from "../selection/floating";
import { editedCels, editedFrames, editTargets } from "./edit-targets";

const at = (frame: string, layer = "L1") => ({ layer, frame });

/** Two layers and four frames, 3x1; on L1 frame N has colour 1 at x = (N - 1) % 3. */
function sample(): Sprite {
  const sprite = createSprite({
    id: "s",
    name: "s",
    width: 3,
    height: 1,
    palette: ["#ff0000", "#ffffff"],
  });
  applyOps(sprite, [
    { type: "add_layer" },
    { type: "add_frame" },
    { type: "add_frame" },
    { type: "add_frame" },
    ...["F1", "F2", "F3", "F4"].map((frame, index) => ({
      type: "set_pixels" as const,
      target: at(frame),
      pixels: [{ x: index % 3, y: 0, color: 1 }],
    })),
  ]);
  return sprite;
}

const rows = (sprite: Sprite): string[] =>
  sprite.frames.map(({ id }) =>
    [...(sprite.cels.get(celKey(at(id)))?.pixels ?? [])].join(""),
  );

/** Frames 2 to 4 on every layer, picked from the last one back. */
const RANGE = {
  layers: [1, 0] as [number, number],
  frames: [3, 1] as [number, number],
};

test("edits go to the active layer on every selected frame, the active one first", () => {
  expect(editTargets(sample(), RANGE, at("F3"))).toEqual([
    at("F3"),
    at("F2"),
    at("F4"),
  ]);
  expect(editedFrames(RANGE, 0, 2)).toEqual([1, 3]);
});

test("without a run of frames around the active cel, only that cel is edited", () => {
  const sprite = sample();
  expect(editTargets(sprite, null, at("F3"))).toEqual([at("F3")]);
  // The active frame, or the active layer, is not among the selected ones.
  expect(editTargets(sprite, RANGE, at("F1"))).toEqual([at("F1")]);
  const topOnly = { ...RANGE, layers: [1, 1] as [number, number] };
  expect(editTargets(sprite, topOnly, at("F3"))).toEqual([at("F3")]);
  expect(editedFrames({ layers: [0, 1], frames: [2, 2] }, 0, 2)).toBeNull();
});

test("linked cels are edited once", () => {
  const sprite = sample();
  applyOps(sprite, [{ type: "link_cels", layer: "L1", frames: ["F2", "F3"] }]);
  expect(editTargets(sprite, RANGE, at("F3"))).toEqual([at("F3"), at("F4")]);
});

test("moving and flipping act on each frame's own pixels", () => {
  const sprite = sample();
  const lift = () => {
    const [first, ...others] = editedCels(
      sprite,
      editTargets(sprite, RANGE, at("F2")),
    );
    return liftFloating(
      [first, ...others],
      3,
      { rect: { x: 0, y: 0, width: 3, height: 1 }, mask: null },
      false,
    );
  };
  const place = (floating: ReturnType<typeof lift>): void => {
    applyOps(
      sprite,
      floatingStrokes(floating, sprite).flatMap((stroke) =>
        stroke.pixels.length > 0
          ? [{ type: "set_pixels" as const, ...stroke }]
          : [],
      ),
    );
  };
  expect(rows(sprite)).toEqual(["100", "010", "001", "100"]);
  place(transformFloating(lift(), "flip_horizontal"));
  expect(rows(sprite)).toEqual(["100", "010", "100", "001"]);
  place({ ...lift(), x: 1 });
  expect(rows(sprite)).toEqual(["100", "001", "010", "000"]);
});

test("an effect previews and changes every selected frame", () => {
  const sprite = sample();
  const targets = editTargets(sprite, RANGE, at("F2"));
  for (const draft of [
    { kind: "outline", color: 2, placement: "outside", corners: false },
    { kind: "adjust", scope: "pixels", hue: 120, saturation: 0, lightness: 0 },
  ] as const) {
    const { ops, preview } = runEffect(sprite, targets, undefined, draft);
    applyOps(sprite, ops);
    expect(rows(preview)).toEqual(rows(sprite));
  }
  expect(rows(sprite)).toEqual(["100", "232", "023", "320"]);
  expect(sprite.palette.colors).toHaveLength(4);
});

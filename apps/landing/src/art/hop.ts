import { applyOps, decodeRows, type Sprite } from "@motif/core";
import { slimeRows } from "./slime";
import { blankSlime } from "./sprite";

const LIFTS = [0, 3, 6, 7, 5, 2];
export const HOP_FRAME_MS = 120;

/** The slime hopping, in six frames tagged "hop". */
export function hopSlime(): Sprite {
  const sprite = blankSlime();
  applyOps(
    sprite,
    LIFTS.slice(1).map(() => ({
      type: "add_frame" as const,
      durationMs: HOP_FRAME_MS,
    })),
  );
  applyOps(sprite, [
    ...sprite.frames.map((frame, index) => ({
      type: "paint_grid" as const,
      target: { layer: "L1", frame: frame.id },
      at: { x: 0, y: 0 },
      grid: decodeRows(slimeRows("shadow", LIFTS[index]), "compact"),
    })),
    {
      type: "set_tag",
      name: "hop",
      fromFrame: sprite.frames[0].id,
      toFrame: sprite.frames[LIFTS.length - 1].id,
    },
  ]);
  return sprite;
}

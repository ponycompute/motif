import {
  applyOps,
  createSprite,
  decodeRows,
  diffMask,
  flattenFrame,
  type Rect,
  type Sprite,
} from "@motif/core";
import {
  IDLE_BOB,
  IDLE_FRAME_MS,
  SLIME_PALETTE,
  SLIME_SIZE,
  type SlimeStage,
  slimeRows,
} from "./slime";

/** A blank slime document, drawn with Motif's own engine like the editor draws. */
export function blankSlime(): Sprite {
  return createSprite({
    id: "landing-slime",
    name: "Slime",
    width: SLIME_SIZE,
    height: SLIME_SIZE,
    palette: SLIME_PALETTE,
  });
}

export interface StageResult {
  /** Bounding box of what changed, as the editor outlines an agent's edit. */
  rect: Rect | null;
  changedPixels: number;
}

/** Paints one stage over the frame with paint_grid, as an agent would, and reports the change. */
export function paintStage(
  sprite: Sprite,
  stage: SlimeStage,
  frame = "F1",
  bob = 0,
): StageResult {
  const patches = applyOps(sprite, [
    {
      type: "paint_grid",
      target: { layer: "L1", frame },
      at: { x: 0, y: 0 },
      grid: decodeRows(slimeRows(stage, bob), "compact"),
    },
  ]);
  const patch = patches.find((each) => each.kind === "pixels");
  if (patch?.kind !== "pixels") {
    return { rect: null, changedPixels: 0 };
  }
  let changedPixels = 0;
  patch.before.forEach((value, index) => {
    if (value !== patch.after[index]) {
      changedPixels++;
    }
  });
  return { rect: patch.rect, changedPixels };
}

/** The finished slime with its four-frame idle. */
export function idleSlime(): Sprite {
  const sprite = blankSlime();
  applyOps(
    sprite,
    IDLE_BOB.slice(1).map(() => ({
      type: "add_frame" as const,
      durationMs: IDLE_FRAME_MS,
    })),
  );
  sprite.frames.forEach((frame, index) => {
    paintStage(sprite, "shadow", frame.id, IDLE_BOB[index]);
  });
  return sprite;
}

export function frameImage(sprite: Sprite, frameId: string): ImageData {
  const image = new ImageData(sprite.width, sprite.height);
  image.data.set(flattenFrame(sprite, frameId));
  return image;
}

/** Pixels that differ from the previous frame, for contact-sheet outlines. */
export function changedFromPrevious(sprite: Sprite, index: number): Uint8Array {
  const previous =
    sprite.frames[(index - 1 + sprite.frames.length) % sprite.frames.length];
  const current = sprite.frames[index];
  return diffMask(sprite, previous.id, current.id);
}

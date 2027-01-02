import { type Cel, type CelTarget, celKey, type Sprite } from "@motif/core";
import type { EditedCel } from "../selection/floating";
import { type CelRange, inRange, normalizeRange } from "./frame-ops";

/**
 * The run of frames an edit changes, as positions: every selected frame while the cel being
 * edited is one of the selected cels. Null when it is only that cel's own frame.
 */
export function editedFrames(
  range: CelRange | null,
  layer: number,
  frame: number,
): [number, number] | null {
  if (!range || !inRange(range, layer, frame)) {
    return null;
  }
  const { frames } = normalizeRange(range);
  return frames[0] < frames[1] ? frames : null;
}

/**
 * The cels an edit changes: the active one first, then those of its layer on the other
 * selected frames. Linked cels share their pixels, so only the first of them is listed.
 * Selecting whole frames selects every layer too, but an edit stays on the active layer.
 */
export function editTargets(
  sprite: Sprite,
  range: CelRange | null,
  active: CelTarget,
): CelTarget[] {
  const activeIndex = sprite.frames.findIndex(
    (frame) => frame.id === active.frame,
  );
  const frames = editedFrames(
    range,
    sprite.layers.findIndex((layer) => layer.id === active.layer),
    activeIndex,
  );
  if (!frames) {
    return [active];
  }
  const targets = [active];
  const seen = new Set<Cel | undefined>([sprite.cels.get(celKey(active))]);
  for (let index = frames[0]; index <= frames[1]; index++) {
    const frame = sprite.frames[index];
    if (!frame || index === activeIndex) {
      continue;
    }
    const target = { layer: active.layer, frame: frame.id };
    const cel = sprite.cels.get(celKey(target));
    if (cel && !seen.has(cel)) {
      seen.add(cel);
      targets.push(target);
    }
  }
  return targets;
}

/** These cels with their pixels; group layers have none. */
export function editedCels(
  sprite: Sprite,
  targets: readonly CelTarget[],
): EditedCel[] {
  return targets.flatMap((target) => {
    const cel = sprite.cels.get(celKey(target));
    return cel ? [{ target, pixels: cel.pixels }] : [];
  });
}

/** "frames 2–5" */
export function framesLabel([from, to]: readonly [number, number]): string {
  return `frames ${from + 1}–${to + 1}`;
}

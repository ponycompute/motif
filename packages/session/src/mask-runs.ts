import { type Clip, MAX_SPRITE_SIZE, MotifError, type Rect } from "@motif/core";

/** A selection's mask as run lengths, unselected first, then selected, and so on by turns. */
export function encodeMask(mask: Uint8Array): number[] {
  const runs: number[] = [];
  let value = 0;
  let length = 0;
  for (const pixel of mask) {
    if (pixel !== value) {
      runs.push(length);
      value = pixel;
      length = 0;
    }
    length++;
  }
  runs.push(length);
  return runs;
}

/** The selection an editor sent: its box, and its mask when it is not the whole box. */
export function decodeSelection(rect: Rect, runs?: readonly number[]): Clip {
  if (!runs) {
    return rect;
  }
  const size = rect.width * rect.height;
  const total = runs.reduce((sum, run) => sum + run, 0);
  if (total !== size || size > MAX_SPRITE_SIZE * MAX_SPRITE_SIZE) {
    throw new MotifError(
      "invalid_argument",
      "The selection's mask does not fit its box.",
    );
  }
  const mask = new Uint8Array(size);
  let at = 0;
  runs.forEach((run, index) => {
    mask.fill(index % 2, at, at + run);
    at += run;
  });
  return { ...rect, mask };
}

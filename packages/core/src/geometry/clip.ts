import type { Rect } from "./rect";

/** A region edits stay inside: a box, and for a selection of another shape, a mask over it. */
export interface Clip extends Rect {
  /** 1 = inside, row-major, width * height. Without one the whole box is inside. */
  mask?: Uint8Array;
}

export function isInClip(clip: Clip, x: number, y: number): boolean {
  const column = x - clip.x;
  const row = y - clip.y;
  return (
    column >= 0 &&
    row >= 0 &&
    column < clip.width &&
    row < clip.height &&
    (!clip.mask || clip.mask[row * clip.width + column] === 1)
  );
}

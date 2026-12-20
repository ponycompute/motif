import {
  blankCelPixels,
  type ColorMode,
  celKey,
  convertPixels,
  type PixelData,
  type PixelWrite,
  type Sprite,
} from "@motif/core";

type MoveFrameOp = { type: "move_frame"; frame: string; index: number };

/**
 * The move_frame ops that take the frames in `moving` out of `order` and put them, in
 * their current order, where `insertBefore` was (a position from 0 to order.length).
 */
export function reorderFrameOps(
  order: readonly string[],
  moving: readonly string[],
  insertBefore: number,
): MoveFrameOp[] {
  const movingSet = new Set(moving);
  const block = order.filter((id) => movingSet.has(id));
  const before = order
    .slice(0, insertBefore)
    .filter((id) => !movingSet.has(id));
  const after = order.slice(insertBefore).filter((id) => !movingSet.has(id));
  const wanted = [...before, ...block, ...after];
  const current = [...order];
  const ops: MoveFrameOp[] = [];
  for (let index = 0; index < wanted.length; index++) {
    if (current[index] !== wanted[index]) {
      const from = current.indexOf(wanted[index]);
      current.splice(from, 1);
      current.splice(index, 0, wanted[index]);
      ops.push({ type: "move_frame", frame: wanted[index], index });
    }
  }
  return ops;
}

/** A block of cels in the timeline: layer and frame positions, both ends included. */
export interface CelRange {
  /** Positions in sprite.layers, 0 being the bottom layer. */
  layers: [number, number];
  frames: [number, number];
}

export function normalizeRange(range: CelRange): CelRange {
  const [l1, l2] = range.layers;
  const [f1, f2] = range.frames;
  return {
    layers: [Math.min(l1, l2), Math.max(l1, l2)],
    frames: [Math.min(f1, f2), Math.max(f1, f2)],
  };
}

export function rangeSize(range: CelRange): number {
  const { layers, frames } = normalizeRange(range);
  return (layers[1] - layers[0] + 1) * (frames[1] - frames[0] + 1);
}

export function inRange(
  range: CelRange | null,
  layer: number,
  frame: number,
): boolean {
  if (!range) {
    return false;
  }
  const { layers, frames } = normalizeRange(range);
  return (
    layer >= layers[0] &&
    layer <= layers[1] &&
    frame >= frames[0] &&
    frame <= frames[1]
  );
}

/** Copied cels: `rows[0]` is the top layer of the block, each row left to right in time. */
export interface CelBlock {
  width: number;
  height: number;
  rows: PixelData[][];
  /** The colour mode and palette they were copied in, to convert them on paste. */
  colorMode: ColorMode;
  palette: string[];
}

export function copyCels(sprite: Sprite, range: CelRange): CelBlock {
  const { layers, frames } = normalizeRange(range);
  const rows: PixelData[][] = [];
  for (let layer = layers[1]; layer >= layers[0]; layer--) {
    const row: PixelData[] = [];
    for (let frame = frames[0]; frame <= frames[1]; frame++) {
      const cel = sprite.cels.get(
        celKey({
          layer: sprite.layers[layer].id,
          frame: sprite.frames[frame].id,
        }),
      );
      row.push(cel ? cel.pixels.slice() : blankCelPixels(sprite));
    }
    rows.push(row);
  }
  return {
    width: sprite.width,
    height: sprite.height,
    rows,
    colorMode: sprite.colorMode,
    palette: [...sprite.palette.colors],
  };
}

type PasteOp =
  | { type: "add_frame" }
  | {
      type: "set_pixels";
      target: { layer: string; frame: string };
      pixels: PixelWrite[];
    };

/**
 * The ops that paste copied cels with their top-left on the given layer and frame. Rows go
 * down the layer stack and stop at the bottom layer; columns that run past the last frame
 * add new frames. Cels copied from a canvas of another size keep their top-left corner.
 */
export function pasteCelOps(
  sprite: Sprite,
  block: CelBlock,
  at: { layer: number; frame: number },
): PasteOp[] {
  const ops: PasteOp[] = [];
  const columns = block.rows[0]?.length ?? 0;
  const missing = Math.max(0, at.frame + columns - sprite.frames.length);
  const frameIds = sprite.frames.map((frame) => frame.id);
  for (let index = 0; index < missing; index++) {
    ops.push({ type: "add_frame" });
    frameIds.push(`F${sprite.nextFrameNumber + index}`);
  }
  block.rows.forEach((row, rowIndex) => {
    const layer = sprite.layers[at.layer - rowIndex];
    if (!layer || layer.group) {
      return;
    }
    row.forEach((copied, column) => {
      const pixels =
        block.colorMode === sprite.colorMode
          ? copied
          : convertPixels(
              copied,
              block.colorMode,
              sprite.colorMode,
              block.colorMode === "indexed"
                ? block.palette
                : sprite.palette.colors,
            );
      const frame = frameIds[at.frame + column];
      const target = { layer: layer.id, frame };
      const current = sprite.cels.get(celKey(target))?.pixels;
      const writes: PixelWrite[] = [];
      for (let y = 0; y < Math.min(block.height, sprite.height); y++) {
        for (let x = 0; x < Math.min(block.width, sprite.width); x++) {
          const color = pixels[y * block.width + x];
          if ((current?.[y * sprite.width + x] ?? 0) !== color) {
            writes.push({ x, y, color });
          }
        }
      }
      if (writes.length > 0) {
        ops.push({ type: "set_pixels", target, pixels: writes });
      }
    });
  });
  return ops;
}

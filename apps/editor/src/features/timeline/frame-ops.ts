import {
  blankCelPixels,
  type Cel,
  celKey,
  type PixelData,
  type PixelWrite,
  type Sprite,
  type TileFlips,
  tileFlips,
  tileId,
  tilemapSize,
  tilesetOfLayer,
} from "@motif/core";
import {
  type PixelSource,
  pixelSource,
  pixelsForSprite,
} from "../selection/copied-pixels";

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
  /** For each row copied from a tilemap layer, the tiles its cels place. */
  tiles: (CopiedTiles | null)[];
  /** Where they were copied from, to keep their colours on paste. */
  source: PixelSource;
}

interface CopiedTiles {
  tileset: string;
  /** One grid per frame. */
  grids: number[][];
}

export function copyCels(sprite: Sprite, range: CelRange): CelBlock {
  const { layers, frames } = normalizeRange(range);
  const rows: PixelData[][] = [];
  const tiles: CelBlock["tiles"] = [];
  for (let layer = layers[1]; layer >= layers[0]; layer--) {
    const row: PixelData[] = [];
    const grids: number[][] = [];
    for (let frame = frames[0]; frame <= frames[1]; frame++) {
      const key = celKey({
        layer: sprite.layers[layer].id,
        frame: sprite.frames[frame].id,
      });
      const cel = sprite.cels.get(key);
      row.push(cel ? cel.pixels.slice() : blankCelPixels(sprite));
      grids.push([...(sprite.tilemaps[key] ?? [])]);
    }
    rows.push(row);
    const tileset = tilesetOfLayer(sprite, sprite.layers[layer].id);
    tiles.push(tileset ? { tileset: tileset.id, grids } : null);
  }
  return {
    width: sprite.width,
    height: sprite.height,
    rows,
    tiles,
    source: pixelSource(sprite),
  };
}

type PasteOp =
  | { type: "add_frame" }
  | { type: "unlink_cel"; layer: string; frame: string }
  | {
      type: "set_pixels";
      target: { layer: string; frame: string };
      pixels: PixelWrite[];
    }
  | {
      type: "set_tiles";
      target: { layer: string; frame: string };
      cells: ({ column: number; row: number; tile: number } & TileFlips)[];
    };

function samePixels(a: PixelData, b: PixelData): boolean {
  return a.length === b.length && a.every((color, index) => color === b[index]);
}

/**
 * The ops that paste copied cels with their top-left on the given layer and frame. Rows go
 * down the layer stack and stop at the bottom layer; columns that run past the last frame
 * add new frames. Cels copied from a canvas of another size keep their top-left corner.
 * Linked cels that get different pictures are unlinked first. Tilemap cels pasted on a
 * layer with the same tileset place the same tiles, leaving the shared tiles alone.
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
  const unlinks: PasteOp[] = [];
  const paints: PasteOp[] = [];
  /** What each existing cel is given, to notice links between the cels pasted on. */
  const pastedOn = new Map<Cel, PixelData>();
  block.rows.forEach((row, rowIndex) => {
    const layer = sprite.layers[at.layer - rowIndex];
    if (!layer || layer.group) {
      return;
    }
    const tileset = tilesetOfLayer(sprite, layer.id);
    const tiles = block.tiles[rowIndex];
    const { columns: across } = tileset
      ? tilemapSize(sprite, tileset)
      : { columns: 1 };
    const sameTiles =
      tileset !== undefined &&
      tiles?.tileset === tileset.id &&
      block.source.spriteId === sprite.id &&
      block.width === sprite.width &&
      block.height === sprite.height;
    row.forEach((copied, column) => {
      const pixels = pixelsForSprite(copied, block.source, sprite);
      const frame = frameIds[at.frame + column];
      const target = { layer: layer.id, frame };
      const cel = sprite.cels.get(celKey(target));
      if (cel) {
        const already = pastedOn.get(cel);
        if (already && samePixels(already, pixels)) {
          return;
        }
        if (already) {
          unlinks.push({ type: "unlink_cel", layer: layer.id, frame });
        } else {
          pastedOn.set(cel, pixels);
        }
      }
      const grid = sameTiles ? tiles?.grids[column] : undefined;
      if (grid?.every((cell) => tileId(cell) < (tileset?.tiles.length ?? 0))) {
        const placed = sprite.tilemaps[celKey(target)];
        const cells = grid.flatMap((cell, index) =>
          (placed?.[index] ?? 0) === cell
            ? []
            : [
                {
                  column: index % across,
                  row: Math.floor(index / across),
                  tile: tileId(cell),
                  ...tileFlips(cell),
                },
              ],
        );
        if (cells.length > 0) {
          paints.push({ type: "set_tiles", target, cells });
        }
        return;
      }
      const current = cel?.pixels;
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
        paints.push({ type: "set_pixels", target, pixels: writes });
      }
    });
  });
  // Unlinking first leaves every cel holding the pixels the writes were worked out from.
  return [...ops, ...unlinks, ...paints];
}

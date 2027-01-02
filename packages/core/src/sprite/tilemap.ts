import { MotifError } from "../errors";
import { linkedKeys } from "./cel-links";
import { blankPixels, type PixelData } from "./color-mode";
import type { Cel, CelKey, Sprite, UserData } from "./sprite";

/**
 * A set of same-sized tiles that tilemap layers place on a grid. Editing a tile changes
 * every place it is used.
 */
export interface Tileset {
  /** "T1", "T2"…; stable, like layer ids. */
  id: string;
  name: string;
  tileWidth: number;
  tileHeight: number;
  /**
   * Each tile's pixels, row-major, `tileWidth * tileHeight` long, in the sprite's storage
   * (palette indices, or RGBA words in rgb and grayscale). Tile 0 is always empty. Treat
   * each array as read-only: an edit replaces it, so structure snapshots can share them.
   */
  tiles: number[][];
  userData?: UserData;
}

/**
 * A grid cell is a tile number with flip flags in its top bits, laid out as .aseprite
 * files store them. The diagonal flip swaps x and y (square tiles only) and applies first,
 * then the x flip, then the y flip: a quarter turn clockwise is diagonal + x.
 */
export const TILE_ID_MASK = 0x1fffffff;
export const TILE_FLIP_X = 0x20000000;
export const TILE_FLIP_Y = 0x40000000;
export const TILE_FLIP_DIAGONAL = 0x80000000;

export interface TileFlips {
  flipX?: boolean;
  flipY?: boolean;
  diagonal?: boolean;
}

/** The tile number of a grid cell, without its flips. */
export function tileId(cell: number): number {
  return cell & TILE_ID_MASK;
}

export function tileFlips(cell: number): Required<TileFlips> {
  return {
    flipX: (cell & TILE_FLIP_X) !== 0,
    flipY: (cell & TILE_FLIP_Y) !== 0,
    diagonal: (cell & TILE_FLIP_DIAGONAL) !== 0,
  };
}

/** A grid cell for this tile turned this way. */
export function tileCell(tile: number, flips: TileFlips = {}): number {
  return (
    (tile |
      (flips.flipX ? TILE_FLIP_X : 0) |
      (flips.flipY ? TILE_FLIP_Y : 0) |
      (flips.diagonal ? TILE_FLIP_DIAGONAL : 0)) >>>
    0
  );
}

/**
 * Which pixel of the stored tile shows at (column, row) of a placed cell, as an index into
 * the tile's pixels.
 */
export function tilePixelIndex(
  cell: number,
  column: number,
  row: number,
  tileWidth: number,
  tileHeight: number,
): number {
  let x = column;
  let y = row;
  // Undo the flips in reverse order: y, then x, then the diagonal.
  if ((cell & TILE_FLIP_Y) !== 0) {
    y = tileHeight - 1 - y;
  }
  if ((cell & TILE_FLIP_X) !== 0) {
    x = tileWidth - 1 - x;
  }
  if ((cell & TILE_FLIP_DIAGONAL) !== 0 && tileWidth === tileHeight) {
    [x, y] = [y, x];
  }
  return y * tileWidth + x;
}

/** Flip flags to try when matching pixels to tiles, plain first. */
function flipVariants(square: boolean): number[] {
  const plain = [0, TILE_FLIP_X, TILE_FLIP_Y, TILE_FLIP_X | TILE_FLIP_Y];
  return square
    ? [...plain, ...plain.map((flags) => (flags | TILE_FLIP_DIAGONAL) >>> 0)]
    : plain;
}

export const MAX_TILESETS = 16;
export const MAX_TILES = 1024;
export const MAX_TILE_SIZE = 256;

export function copyTileset(tileset: Tileset): Tileset {
  return { ...tileset, tiles: tileset.tiles.slice() };
}

export function emptyTile(tileset: Pick<Tileset, "tileWidth" | "tileHeight">) {
  return new Array<number>(tileset.tileWidth * tileset.tileHeight).fill(0);
}

/** The grid a tilemap cel has with this tileset: enough cells to cover the canvas. */
export function tilemapSize(
  sprite: Pick<Sprite, "width" | "height">,
  tileset: Pick<Tileset, "tileWidth" | "tileHeight">,
): { columns: number; rows: number } {
  return {
    columns: Math.ceil(sprite.width / tileset.tileWidth),
    rows: Math.ceil(sprite.height / tileset.tileHeight),
  };
}

export function requireTileset(
  sprite: Pick<Sprite, "tilesets">,
  opType: string,
  id: string,
): Tileset {
  const tileset = sprite.tilesets.find((candidate) => candidate.id === id);
  if (!tileset) {
    throw new MotifError(
      "invalid_argument",
      `${opType}: no tileset "${id}". Tilesets: ${sprite.tilesets.map((candidate) => candidate.id).join(", ") || "none"}.`,
    );
  }
  return tileset;
}

/** The tileset of a tilemap layer, or undefined for any other layer. */
export function tilesetOfLayer(
  sprite: Pick<Sprite, "layers" | "tilesets">,
  layerId: string,
): Tileset | undefined {
  const id = sprite.layers.find((layer) => layer.id === layerId)?.tileset;
  return id === undefined
    ? undefined
    : sprite.tilesets.find((tileset) => tileset.id === id);
}

/** Draws a tilemap grid as cel pixels; tiles past the canvas edge are cut off. */
export function renderTilemap(
  sprite: Pick<Sprite, "width" | "height" | "colorMode">,
  tileset: Tileset,
  grid: readonly number[],
): PixelData {
  const pixels = blankPixels(sprite.colorMode, sprite.width * sprite.height);
  const { columns } = tilemapSize(sprite, tileset);
  const { tileWidth, tileHeight } = tileset;
  grid.forEach((value, cell) => {
    const tileIndex = tileId(value);
    const tile = tileset.tiles[tileIndex];
    if (tileIndex === 0 || !tile) {
      return;
    }
    const left = (cell % columns) * tileWidth;
    const top = Math.floor(cell / columns) * tileHeight;
    for (let row = 0; row < tileHeight && top + row < sprite.height; row++) {
      for (
        let column = 0;
        column < tileWidth && left + column < sprite.width;
        column++
      ) {
        pixels[(top + row) * sprite.width + left + column] =
          tile[tilePixelIndex(value, column, row, tileWidth, tileHeight)];
      }
    }
  });
  return pixels;
}

/** The pixels under one grid cell, as a tile; anything past the canvas reads as empty. */
function cutTile(
  sprite: Pick<Sprite, "width" | "height">,
  tileset: Tileset,
  pixels: PixelData,
  left: number,
  top: number,
): number[] {
  const tile = emptyTile(tileset);
  for (let row = 0; row < tileset.tileHeight; row++) {
    for (let column = 0; column < tileset.tileWidth; column++) {
      const x = left + column;
      const y = top + row;
      if (x < sprite.width && y < sprite.height) {
        tile[row * tileset.tileWidth + column] = pixels[y * sprite.width + x];
      }
    }
  }
  return tile;
}

function tileKey(tile: readonly number[]): string {
  return tile.join(",");
}

/** The cell that shows `cut` using a known tile, plain if possible, else flipped. */
function matchTile(
  cut: readonly number[],
  known: ReadonlyMap<string, number>,
  tileset: Pick<Tileset, "tileWidth" | "tileHeight">,
): number | undefined {
  const { tileWidth, tileHeight } = tileset;
  for (const flags of flipVariants(tileWidth === tileHeight)) {
    // The stored tile that, placed with these flips, shows `cut`.
    const stored = new Array<number>(cut.length);
    for (let row = 0; row < tileHeight; row++) {
      for (let column = 0; column < tileWidth; column++) {
        stored[tilePixelIndex(flags, column, row, tileWidth, tileHeight)] =
          cut[row * tileWidth + column];
      }
    }
    const index = known.get(tileKey(stored));
    if (index !== undefined) {
      return (index | flags) >>> 0;
    }
  }
  return undefined;
}

/**
 * Cuts pixels into tiles: each cell becomes the first tile that looks the same, plain or
 * flipped, or a new tile appended to `tileset.tiles` (which this replaces), or 0 when it
 * is empty.
 */
export function deriveTilemap(
  sprite: Pick<Sprite, "width" | "height">,
  tileset: Tileset,
  pixels: PixelData,
): number[] {
  const { columns, rows } = tilemapSize(sprite, tileset);
  const known = new Map<string, number>();
  tileset.tiles.forEach((tile, index) => {
    const key = tileKey(tile);
    if (index > 0 && !known.has(key)) {
      known.set(key, index);
    }
  });
  const tiles = tileset.tiles.slice();
  const grid: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const tile = cutTile(
        sprite,
        tileset,
        pixels,
        column * tileset.tileWidth,
        row * tileset.tileHeight,
      );
      if (tile.every((value) => value === 0)) {
        grid.push(0);
        continue;
      }
      const match = matchTile(tile, known, tileset);
      if (match !== undefined) {
        grid.push(match);
        continue;
      }
      known.set(tileKey(tile), tiles.length);
      grid.push(tiles.length);
      tiles.push(tile);
    }
  }
  tileset.tiles = tiles;
  return grid;
}

function samePixels(a: PixelData, b: PixelData): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

/**
 * Brings tilemap grids and the cels they draw back in step after a change:
 *
 * - grids go away with their cel or layer;
 * - a tilemap cel without a grid of the right size (a new frame, an imported or resized
 *   cel) is cut into tiles from its pixels;
 * - every tilemap cel is drawn again from its grid, so an edited tile shows everywhere
 *   it is used. A cel whose pixels change becomes a new cel object, with its links kept.
 */
export function syncTilemaps(sprite: Sprite): void {
  if (
    !sprite.layers.some((layer) => layer.tileset !== undefined) &&
    Object.keys(sprite.tilemaps).length === 0
  ) {
    return;
  }
  const tilemaps: Record<string, number[]> = {};
  const grids = new Map<Cel, { grid: number[]; tileset: Tileset }>();
  for (const layer of sprite.layers) {
    if (layer.tileset === undefined) {
      continue;
    }
    const tileset = sprite.tilesets.find(
      (candidate) => candidate.id === layer.tileset,
    );
    if (!tileset) {
      continue;
    }
    const { columns, rows } = tilemapSize(sprite, tileset);
    for (const frame of sprite.frames) {
      const key: CelKey = `${layer.id}:${frame.id}`;
      const cel = sprite.cels.get(key);
      if (!cel) {
        continue;
      }
      let entry = grids.get(cel);
      if (!entry) {
        const existing = sprite.tilemaps[key];
        const grid =
          existing && existing.length === columns * rows
            ? existing
            : deriveTilemap(sprite, tileset, cel.pixels);
        entry = { grid, tileset };
        grids.set(cel, entry);
      }
      tilemaps[key] = entry.grid;
    }
  }
  sprite.tilemaps = tilemaps;
  for (const [cel, { grid, tileset }] of grids) {
    const pixels = renderTilemap(sprite, tileset, grid);
    if (samePixels(pixels, cel.pixels)) {
      continue;
    }
    const drawn: Cel = { pixels };
    const keys = [...sprite.cels]
      .filter(([, candidate]) => candidate === cel)
      .map(([key]) => key);
    for (const key of keys) {
      sprite.cels.set(key, drawn);
    }
  }
}

/** Sets a cel's grid, and the grids of the cels linked to it. */
export function setTilemapGrid(
  sprite: Sprite,
  key: CelKey,
  grid: number[],
): void {
  sprite.tilemaps = { ...sprite.tilemaps, [key]: grid };
  for (const partner of linkedKeys(sprite.cels, key)) {
    sprite.tilemaps[partner] = grid;
  }
}

/**
 * The grid a tilemap cel gets when the canvas is resized and the drawing moves by a whole
 * number of tiles: the same tiles, moved along. Null when the drawing no longer lines up with
 * the grid, so it has to be cut into tiles again.
 */
export function moveTilemapGrid(
  grid: readonly number[],
  tileset: Pick<Tileset, "tileWidth" | "tileHeight">,
  from: Pick<Sprite, "width" | "height">,
  to: Pick<Sprite, "width" | "height">,
  offset: { x: number; y: number },
): number[] | null {
  const across = offset.x / tileset.tileWidth;
  const down = offset.y / tileset.tileHeight;
  if (!Number.isInteger(across) || !Number.isInteger(down)) {
    return null;
  }
  const before = tilemapSize(from, tileset);
  const after = tilemapSize(to, tileset);
  const moved = new Array<number>(after.columns * after.rows).fill(0);
  for (let row = 0; row < after.rows; row++) {
    for (let column = 0; column < after.columns; column++) {
      const sourceColumn = column - across;
      const sourceRow = row - down;
      if (
        sourceColumn >= 0 &&
        sourceRow >= 0 &&
        sourceColumn < before.columns &&
        sourceRow < before.rows
      ) {
        moved[row * after.columns + column] =
          grid[sourceRow * before.columns + sourceColumn];
      }
    }
  }
  return moved;
}

/** Which tiles any tilemap uses, by tileset id. */
export function tilesInUse(sprite: Sprite, tilesetId: string): Set<number> {
  const used = new Set<number>();
  for (const layer of sprite.layers) {
    if (layer.tileset !== tilesetId) {
      continue;
    }
    for (const frame of sprite.frames) {
      for (const cell of sprite.tilemaps[`${layer.id}:${frame.id}`] ?? []) {
        used.add(tileId(cell));
      }
    }
  }
  return used;
}

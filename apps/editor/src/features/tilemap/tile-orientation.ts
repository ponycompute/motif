import {
  TILE_FLIP_DIAGONAL,
  TILE_FLIP_X,
  TILE_FLIP_Y,
  type Tileset,
  tilePixelIndex,
} from "@motif/core";

/** How the tile tool turns the tile it places: flip flags as grid cells carry them. */
export type TileOrientation = number;

const ALL = [0, TILE_FLIP_X, TILE_FLIP_Y, TILE_FLIP_X | TILE_FLIP_Y].flatMap(
  (flags) => [flags >>> 0, (flags | TILE_FLIP_DIAGONAL) >>> 0],
);

const SIZE = 3;

/** The orientation whose look is `orientation`'s with `move` applied to what is shown. */
function compose(
  orientation: TileOrientation,
  move: (column: number, row: number) => [number, number],
): TileOrientation {
  const wanted = (column: number, row: number): number =>
    tilePixelIndex(orientation, ...move(column, row), SIZE, SIZE);
  return (
    ALL.find((candidate) => {
      for (let row = 0; row < SIZE; row++) {
        for (let column = 0; column < SIZE; column++) {
          if (
            tilePixelIndex(candidate, column, row, SIZE, SIZE) !==
            wanted(column, row)
          ) {
            return false;
          }
        }
      }
      return true;
    }) ?? 0
  );
}

export function flipShownX(orientation: TileOrientation): TileOrientation {
  return compose(orientation, (column, row) => [SIZE - 1 - column, row]);
}

export function flipShownY(orientation: TileOrientation): TileOrientation {
  return compose(orientation, (column, row) => [column, SIZE - 1 - row]);
}

/** A quarter turn clockwise of what is shown. */
export function turnShown(orientation: TileOrientation): TileOrientation {
  return compose(orientation, (column, row) => [row, SIZE - 1 - column]);
}

/** The orientation as it applies to this tileset: only square tiles turn diagonally. */
export function orientationFor(
  tileset: Pick<Tileset, "tileWidth" | "tileHeight">,
  orientation: TileOrientation,
): TileOrientation {
  return tileset.tileWidth === tileset.tileHeight
    ? orientation
    : (orientation & (TILE_FLIP_X | TILE_FLIP_Y)) >>> 0;
}

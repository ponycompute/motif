import {
  celToRgba,
  type Sprite,
  TILE_FLIP_DIAGONAL,
  TILE_FLIP_X,
  TILE_FLIP_Y,
  TILE_ID_MASK,
  type Tileset,
  tilemapSize,
} from "@motif/core";
import { scaleNearest } from "./sprite-sheet";

export interface TilesetSheet {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** The .json beside the image: tile size, where tiles sit, and every tilemap's grid. */
  metadata: {
    tileset: {
      id: string;
      name: string;
      image: string;
      imageWidth: number;
      imageHeight: number;
      tileWidth: number;
      tileHeight: number;
      /** Tiles 1..tileCount; tile n sits at cell n - 1, counted along rows. */
      tileCount: number;
      columns: number;
    };
    /** Bits on a cell value that mark it flipped; the rest is the tile number. */
    flags: { flipX: number; flipY: number; diagonal: number; tileMask: number };
    tilemaps: {
      layer: string;
      layerName: string;
      frame: string;
      columns: number;
      rows: number;
      /** Row by row; 0 is an empty cell. */
      cells: number[];
    }[];
  };
}

/**
 * The tiles of one tileset laid out in a grid (tile 0, the empty tile, left out), with
 * the grids of the tilemap layers that use it, for game engines to build levels from.
 */
export function buildTilesetSheet(
  sprite: Sprite,
  tileset: Tileset,
  options: { columns?: number; scale?: number; imageName: string },
): TilesetSheet {
  const scale = options.scale ?? 1;
  const count = tileset.tiles.length - 1;
  const columns = Math.max(
    1,
    Math.min(
      options.columns ?? Math.ceil(Math.sqrt(count)),
      Math.max(1, count),
    ),
  );
  const rows = Math.max(1, Math.ceil(count / columns));
  const { tileWidth, tileHeight } = tileset;
  const width = columns * tileWidth;
  const height = rows * tileHeight;
  const rgba = new Uint8ClampedArray(width * height * 4);
  tileset.tiles.slice(1).forEach((tile, index) => {
    const pixels =
      sprite.colorMode === "indexed"
        ? Uint8Array.from(tile)
        : Uint32Array.from(tile);
    const tileRgba = celToRgba(sprite.palette, pixels);
    const left = (index % columns) * tileWidth;
    const top = Math.floor(index / columns) * tileHeight;
    for (let row = 0; row < tileHeight; row++) {
      rgba.set(
        tileRgba.subarray(row * tileWidth * 4, (row + 1) * tileWidth * 4),
        ((top + row) * width + left) * 4,
      );
    }
  });
  const tilemaps = sprite.layers.flatMap((layer) =>
    layer.tileset !== tileset.id
      ? []
      : sprite.frames.flatMap((frame) => {
          const cells = sprite.tilemaps[`${layer.id}:${frame.id}`];
          if (!cells) {
            return [];
          }
          const size = tilemapSize(sprite, tileset);
          return [
            {
              layer: layer.id,
              layerName: layer.name,
              frame: frame.id,
              columns: size.columns,
              rows: size.rows,
              cells: [...cells],
            },
          ];
        }),
  );
  return {
    rgba: scaleNearest(rgba, width, height, scale),
    width: width * scale,
    height: height * scale,
    metadata: {
      tileset: {
        id: tileset.id,
        name: tileset.name,
        image: options.imageName,
        imageWidth: width * scale,
        imageHeight: height * scale,
        tileWidth: tileWidth * scale,
        tileHeight: tileHeight * scale,
        tileCount: count,
        columns,
      },
      flags: {
        flipX: TILE_FLIP_X,
        flipY: TILE_FLIP_Y,
        diagonal: TILE_FLIP_DIAGONAL,
        tileMask: TILE_ID_MASK,
      },
      tilemaps,
    },
  };
}

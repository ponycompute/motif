import type { ColorMode } from "../sprite/color-mode";
import type {
  ExportTarget,
  Frame,
  Layer,
  Slice,
  Sprite,
  Tag,
  UserData,
} from "../sprite/sprite";
import { copyTileset, type Tileset } from "../sprite/tilemap";

/** Everything about a sprite's shape other than pixels and palette. */
export interface Structure {
  name: string;
  width: number;
  height: number;
  /** Absent from structures sent by older servers, which were all indexed. */
  colorMode?: ColorMode;
  layers: Layer[];
  frames: Frame[];
  tags: Tag[];
  /** Absent from structures sent by older servers, which had no slices. */
  slices?: Slice[];
  /** Absent from structures sent by older servers, which had no tilemaps. */
  tilesets?: Tileset[];
  tilemaps?: Record<string, number[]>;
  /** Absent when no cel has user data. */
  celUserData?: Record<string, UserData>;
  exportTargets: ExportTarget[];
  nextLayerNumber: number;
  nextFrameNumber: number;
  nextTilesetNumber?: number;
}

export function captureStructure(sprite: Structure): Structure {
  return {
    name: sprite.name,
    width: sprite.width,
    height: sprite.height,
    colorMode: sprite.colorMode ?? "indexed",
    layers: sprite.layers.map((layer) => ({ ...layer })),
    frames: sprite.frames.map((frame) => ({ ...frame })),
    tags: sprite.tags.map((tag) => ({ ...tag })),
    slices: (sprite.slices ?? []).map(copySlice),
    // Tile and grid arrays are never changed in place, so a snapshot can share them.
    tilesets: (sprite.tilesets ?? []).map(copyTileset),
    tilemaps: { ...sprite.tilemaps },
    ...(sprite.celUserData ? { celUserData: { ...sprite.celUserData } } : {}),
    // Older clients and saved documents predate export targets.
    exportTargets: (sprite.exportTargets ?? []).map((target) => ({
      ...target,
    })),
    nextLayerNumber: sprite.nextLayerNumber,
    nextFrameNumber: sprite.nextFrameNumber,
    nextTilesetNumber: sprite.nextTilesetNumber ?? 1,
  };
}

export function restoreStructure(sprite: Sprite, structure: Structure): void {
  const copy = captureStructure(structure);
  sprite.name = copy.name;
  sprite.width = copy.width;
  sprite.height = copy.height;
  sprite.colorMode = copy.colorMode ?? "indexed";
  sprite.layers = copy.layers;
  sprite.frames = copy.frames;
  sprite.tags = copy.tags;
  sprite.slices = copy.slices ?? [];
  sprite.tilesets = copy.tilesets ?? [];
  sprite.tilemaps = copy.tilemaps ?? {};
  sprite.celUserData = copy.celUserData;
  sprite.nextTilesetNumber = copy.nextTilesetNumber ?? 1;
  sprite.exportTargets = copy.exportTargets;
  sprite.nextLayerNumber = copy.nextLayerNumber;
  sprite.nextFrameNumber = copy.nextFrameNumber;
}

export function copySlice(slice: Slice): Slice {
  return {
    ...slice,
    ...(slice.center ? { center: { ...slice.center } } : {}),
    ...(slice.pivot ? { pivot: { ...slice.pivot } } : {}),
  };
}

export function structuresEqual(a: Structure, b: Structure): boolean {
  const key = (structure: Structure): string =>
    JSON.stringify([
      structure.name,
      structure.width,
      structure.height,
      structure.colorMode ?? "indexed",
      structure.layers.map((layer) => [
        layer.id,
        layer.name,
        layer.visible,
        layer.opacity,
        layer.blendMode ?? "normal",
        layer.group ?? false,
        layer.parent ?? null,
        layer.reference ?? false,
        layer.tileset ?? null,
        layer.isolated ?? false,
        layer.userData ?? null,
        layer.asepriteFlags ?? null,
      ]),
      structure.frames.map((frame) => [frame.id, frame.durationMs]),
      structure.tags.map((tag) => [
        tag.name,
        tag.fromFrame,
        tag.toFrame,
        tag.direction ?? "forward",
        tag.userData ?? null,
      ]),
      structure.slices ?? [],
      (structure.exportTargets ?? []).map((target) => [
        target.format,
        target.path,
        target.scale,
        target.tag,
        target.frame,
        target.columns,
        target.trim,
        target.padding,
        target.layout,
        target.mergeDuplicates,
        target.splitLayers,
        target.tileset,
      ]),
      structure.nextLayerNumber,
      structure.nextFrameNumber,
      structure.nextTilesetNumber ?? 1,
      (structure.tilesets ?? []).map((tileset) => [
        tileset.id,
        tileset.name,
        tileset.tileWidth,
        tileset.tileHeight,
        tileset.tiles.length,
        tileset.userData ?? null,
      ]),
      Object.entries(structure.celUserData ?? {}).sort(([one], [other]) =>
        one < other ? -1 : 1,
      ),
      Object.keys(structure.tilemaps ?? {}).sort(),
    ]);
  return key(a) === key(b) && tilesEqual(a, b) && gridsEqual(a, b);
}

function arraysEqual(a: readonly number[], b: readonly number[]): boolean {
  if (a === b) {
    return true;
  }
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Called once the tilesets' shapes are known to match. */
function tilesEqual(a: Structure, b: Structure): boolean {
  const other = b.tilesets ?? [];
  return (a.tilesets ?? []).every((tileset, index) =>
    tileset.tiles.every((tile, tileIndex) =>
      arraysEqual(tile, other[index].tiles[tileIndex]),
    ),
  );
}

/** Called once both have grids for the same cels. */
function gridsEqual(a: Structure, b: Structure): boolean {
  const other = b.tilemaps ?? {};
  return Object.entries(a.tilemaps ?? {}).every(([key, grid]) =>
    arraysEqual(grid, other[key]),
  );
}

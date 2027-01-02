import { MotifError } from "../errors";
import { validateExportTarget } from "../export/export-target";
import { normalizeHexColor } from "../palette/color";
import { linkedKeys, linkTarget } from "../sprite/cel-links";
import {
  blankPixels,
  COLOR_MODES,
  type ColorMode,
  convertPixels,
  resolveModeColor,
} from "../sprite/color-mode";
import { layerBlock, validateLayerTree } from "../sprite/layer-tree";
import {
  anchorOffset,
  requireCanvasSize,
  resizePixels,
} from "../sprite/resize";
import {
  BLEND_MODES,
  blankCelPixels,
  type Cel,
  type CelKey,
  celKey,
  DEFAULT_FRAME_DURATION_MS,
  getCel,
  MAX_SPRITE_SIZE,
  type Slice,
  type Sprite,
  TAG_DIRECTIONS,
  type Tag,
} from "../sprite/sprite";
import {
  emptyTile,
  MAX_TILE_SIZE,
  MAX_TILES,
  MAX_TILESETS,
  moveTilemapGrid,
  requireTileset,
  setTilemapGrid,
  syncTilemaps,
  type Tileset,
  tileCell,
  tileId,
  tilemapSize,
  tilePixelIndex,
  tilesetOfLayer,
} from "../sprite/tilemap";
import { captureStructure, structuresEqual } from "../structure/structure";
import { applyPixelOp } from "./apply-pixel-op";
import { mergeLayers } from "./merge-layers";
import type {
  CelSnapshot,
  PixelOp,
  PixelPatch,
  StructureOp,
  StructurePatch,
} from "./op";

export const MAX_LAYERS = 64;
export const MAX_FRAMES = 256;

/** The bit of `Layer.asepriteFlags` that marks a file's background layer. */
const ASEPRITE_BACKGROUND_FLAG = 8;

function requireLayerIndex(
  sprite: Sprite,
  opType: string,
  layerId: string,
): number {
  const index = sprite.layers.findIndex((layer) => layer.id === layerId);
  if (index < 0) {
    throw new MotifError(
      "layer_not_found",
      `${opType}: no layer "${layerId}". Layers: ${sprite.layers.map((layer) => layer.id).join(", ")}.`,
    );
  }
  return index;
}

function requireFrameIndex(
  sprite: Sprite,
  opType: string,
  frameId: string,
): number {
  const index = sprite.frames.findIndex((frame) => frame.id === frameId);
  if (index < 0) {
    throw new MotifError(
      "frame_not_found",
      `${opType}: no frame "${frameId}". Frames: ${sprite.frames.map((frame) => frame.id).join(", ")}.`,
    );
  }
  return index;
}

function requirePosition(
  opType: string,
  index: number | undefined,
  max: number,
): number {
  if (index === undefined) {
    return max;
  }
  if (!Number.isInteger(index) || index < 0 || index > max) {
    throw new MotifError(
      "invalid_argument",
      `${opType}: index must be an integer from 0 to ${max}; got ${index}.`,
    );
  }
  return index;
}

function requireDuration(opType: string, durationMs: number): void {
  if (!Number.isInteger(durationMs) || durationMs < 1 || durationMs > 60_000) {
    throw new MotifError(
      "invalid_argument",
      `${opType}: durationMs must be an integer from 1 to 60000; got ${durationMs}.`,
    );
  }
}

function requireName(opType: string, value: string): string {
  const name = value.trim();
  if (name === "" || name.length > 80) {
    throw new MotifError(
      "invalid_argument",
      `${opType}: the name must be 1 to 80 characters.`,
    );
  }
  return name;
}

function replaceTileset(sprite: Sprite, tileset: Tileset): void {
  sprite.tilesets = sprite.tilesets.map((candidate) =>
    candidate.id === tileset.id ? tileset : candidate,
  );
}

function convertTile(
  tile: readonly number[],
  from: ColorMode,
  to: ColorMode,
  palette: readonly string[],
): number[] {
  const pixels = blankPixels(from, tile.length);
  pixels.set(tile);
  return Array.from(convertPixels(pixels, from, to, palette));
}

/** Each case validates everything before it changes anything. */
function mutate(sprite: Sprite, op: StructureOp): void {
  const blank = (): Cel => ({
    pixels: blankCelPixels(sprite),
  });
  switch (op.type) {
    case "add_layer": {
      if (sprite.layers.length >= MAX_LAYERS) {
        throw new MotifError(
          "invalid_argument",
          `add_layer: a sprite holds at most ${MAX_LAYERS} layers.`,
        );
      }
      const parentIndex =
        op.parent === undefined
          ? -1
          : requireLayerIndex(sprite, op.type, op.parent);
      const index = requirePosition(
        op.type,
        op.index ?? (parentIndex >= 0 ? parentIndex : undefined),
        sprite.layers.length,
      );
      if (op.tileset !== undefined) {
        requireTileset(sprite, op.type, op.tileset);
        if (op.group || op.reference) {
          throw new MotifError(
            "invalid_argument",
            "add_layer: a tilemap layer cannot be a group or a reference layer.",
          );
        }
      }
      const id = `L${sprite.nextLayerNumber}`;
      const layers = sprite.layers.slice();
      layers.splice(index, 0, {
        id,
        name:
          op.name ??
          `${op.group ? "Group" : "Layer"} ${sprite.nextLayerNumber}`,
        visible: true,
        opacity: 1,
        ...(op.group ? { group: true } : {}),
        ...(op.parent !== undefined ? { parent: op.parent } : {}),
        ...(op.reference && !op.group ? { reference: true } : {}),
        ...(op.tileset !== undefined ? { tileset: op.tileset } : {}),
      });
      validateLayerTree(layers, op.type);
      sprite.layers = layers;
      sprite.nextLayerNumber += 1;
      if (!op.group) {
        for (const frame of sprite.frames) {
          sprite.cels.set(celKey({ layer: id, frame: frame.id }), blank());
        }
      }
      return;
    }
    case "remove_layer": {
      // A group goes with everything in it.
      const [start, end] = layerBlock(
        sprite.layers,
        requireLayerIndex(sprite, op.type, op.layer),
      );
      const removed = sprite.layers.slice(start, end + 1);
      const kept = [
        ...sprite.layers.slice(0, start),
        ...sprite.layers.slice(end + 1),
      ];
      if (!kept.some((layer) => !layer.group)) {
        throw new MotifError(
          "invalid_argument",
          "remove_layer: a sprite must keep at least one layer that is not a group.",
        );
      }
      sprite.layers = kept;
      for (const layer of removed) {
        for (const frame of sprite.frames) {
          sprite.cels.delete(celKey({ layer: layer.id, frame: frame.id }));
        }
      }
      return;
    }
    case "duplicate_layer": {
      const [start, end] = layerBlock(
        sprite.layers,
        requireLayerIndex(sprite, op.type, op.layer),
      );
      const originals = sprite.layers.slice(start, end + 1);
      if (sprite.layers.length + originals.length > MAX_LAYERS) {
        throw new MotifError(
          "invalid_argument",
          `duplicate_layer: a sprite holds at most ${MAX_LAYERS} layers.`,
        );
      }
      const top = originals[originals.length - 1];
      const name =
        op.name === undefined
          ? `${top.name.slice(0, 75)} copy`
          : requireName(op.type, op.name);
      const ids = new Map(
        [top, ...originals.slice(0, -1)].map((layer, offset) => [
          layer.id,
          `L${sprite.nextLayerNumber + offset}`,
        ]),
      );
      const copyKey = (key: string): CelKey | undefined => {
        const at = key.indexOf(":");
        const id = ids.get(key.slice(0, at));
        return id === undefined
          ? undefined
          : celKey({ layer: id, frame: key.slice(at + 1) });
      };
      const copies = originals.map((layer) => {
        const copy = {
          ...layer,
          id: ids.get(layer.id) ?? layer.id,
          ...(layer === top ? { name } : {}),
        };
        const parent = layer.parent && ids.get(layer.parent);
        if (parent) {
          copy.parent = parent;
        }
        // Only the bottom layer can be a file's background, so its copy is an ordinary layer.
        if ((layer.asepriteFlags ?? 0) & ASEPRITE_BACKGROUND_FLAG) {
          delete copy.asepriteFlags;
        }
        return copy;
      });
      sprite.layers = [
        ...sprite.layers.slice(0, end + 1),
        ...copies,
        ...sprite.layers.slice(end + 1),
      ];
      sprite.nextLayerNumber += originals.length;
      const copiedCels = new Map<Cel, Cel>();
      for (const [key, cel] of [...sprite.cels]) {
        const to = copyKey(key);
        if (to) {
          const copy = copiedCels.get(cel) ?? { pixels: cel.pixels.slice() };
          copiedCels.set(cel, copy);
          sprite.cels.set(to, copy);
        }
      }
      const withCopies = <T>(record: Record<string, T>): Record<string, T> => {
        const all = { ...record };
        for (const [key, value] of Object.entries(record)) {
          const to = copyKey(key);
          if (to) {
            all[to] = value;
          }
        }
        return all;
      };
      sprite.tilemaps = withCopies(sprite.tilemaps);
      if (sprite.celUserData) {
        sprite.celUserData = withCopies(sprite.celUserData);
      }
      return;
    }
    case "merge_down":
    case "merge_group":
      mergeLayers(sprite, op);
      return;
    case "update_layer": {
      const layer = sprite.layers[requireLayerIndex(sprite, op.type, op.layer)];
      if (op.opacity !== undefined && !(op.opacity >= 0 && op.opacity <= 1)) {
        throw new MotifError(
          "invalid_argument",
          `update_layer: opacity must be from 0 to 1; got ${op.opacity}.`,
        );
      }
      if (op.blendMode !== undefined && !BLEND_MODES.includes(op.blendMode)) {
        throw new MotifError(
          "invalid_argument",
          `update_layer: blendMode must be one of ${BLEND_MODES.join(", ")}; got ${JSON.stringify(op.blendMode)}.`,
        );
      }
      if (op.reference && (layer.group || layer.tileset !== undefined)) {
        throw new MotifError(
          "invalid_argument",
          `update_layer: a ${layer.group ? "group" : "tilemap layer"} cannot be a reference layer.`,
        );
      }
      layer.name = op.name ?? layer.name;
      layer.visible = op.visible ?? layer.visible;
      if (op.reference === false) {
        delete layer.reference;
      } else if (op.reference) {
        layer.reference = true;
      }
      layer.opacity = op.opacity ?? layer.opacity;
      if (op.blendMode === "normal") {
        delete layer.blendMode;
      } else if (op.blendMode !== undefined) {
        layer.blendMode = op.blendMode;
      }
      return;
    }
    case "move_layer": {
      const from = requireLayerIndex(sprite, op.type, op.layer);
      const [start, end] = layerBlock(sprite.layers, from);
      const block = sprite.layers.slice(start, end + 1);
      const rest = [
        ...sprite.layers.slice(0, start),
        ...sprite.layers.slice(end + 1),
      ];
      const to = requirePosition(op.type, op.index, rest.length);
      if (op.parent && block.some((layer) => layer.id === op.parent)) {
        throw new MotifError(
          "invalid_argument",
          `move_layer: a group cannot go inside itself.`,
        );
      }
      const moved = { ...sprite.layers[from] };
      if (op.parent === null) {
        delete moved.parent;
      } else if (op.parent !== undefined) {
        moved.parent = op.parent;
      }
      block[block.length - 1] = moved;
      const layers = [...rest.slice(0, to), ...block, ...rest.slice(to)];
      validateLayerTree(layers, op.type);
      sprite.layers = layers;
      return;
    }
    case "add_frame": {
      if (sprite.frames.length >= MAX_FRAMES) {
        throw new MotifError(
          "invalid_argument",
          `add_frame: a sprite holds at most ${MAX_FRAMES} frames.`,
        );
      }
      const index = requirePosition(op.type, op.index, sprite.frames.length);
      const source =
        op.copyOf === undefined
          ? undefined
          : sprite.frames[requireFrameIndex(sprite, op.type, op.copyOf)];
      const durationMs =
        op.durationMs ?? source?.durationMs ?? DEFAULT_FRAME_DURATION_MS;
      requireDuration(op.type, durationMs);
      const id = `F${sprite.nextFrameNumber}`;
      sprite.frames.splice(index, 0, { id, durationMs });
      sprite.nextFrameNumber += 1;
      for (const layer of sprite.layers) {
        if (layer.group) {
          continue;
        }
        const copied =
          source &&
          sprite.cels.get(celKey({ layer: layer.id, frame: source.id }));
        sprite.cels.set(
          celKey({ layer: layer.id, frame: id }),
          copied
            ? op.linked
              ? copied
              : { pixels: copied.pixels.slice() }
            : blank(),
        );
        // A copied tilemap keeps its own tiles, rather than being cut again from its pixels.
        const grid =
          source &&
          sprite.tilemaps[celKey({ layer: layer.id, frame: source.id })];
        if (grid) {
          sprite.tilemaps = {
            ...sprite.tilemaps,
            [celKey({ layer: layer.id, frame: id })]: grid,
          };
        }
        const userData =
          source &&
          sprite.celUserData?.[celKey({ layer: layer.id, frame: source.id })];
        if (userData) {
          sprite.celUserData = {
            ...sprite.celUserData,
            [celKey({ layer: layer.id, frame: id })]: userData,
          };
        }
      }
      return;
    }
    case "remove_frame": {
      const index = requireFrameIndex(sprite, op.type, op.frame);
      if (sprite.frames.length === 1) {
        throw new MotifError(
          "invalid_argument",
          "remove_frame: a sprite must keep at least one frame.",
        );
      }
      // Tags that start or end on the frame shrink by one; a tag of only that frame goes away.
      const previous = sprite.frames[index - 1]?.id;
      const next = sprite.frames[index + 1]?.id;
      sprite.tags = sprite.tags.flatMap((tag) => {
        if (tag.fromFrame === op.frame && tag.toFrame === op.frame) {
          return [];
        }
        return [
          {
            ...tag,
            fromFrame:
              tag.fromFrame === op.frame && next ? next : tag.fromFrame,
            toFrame:
              tag.toFrame === op.frame && previous ? previous : tag.toFrame,
          },
        ];
      });
      sprite.frames.splice(index, 1);
      for (const layer of sprite.layers) {
        sprite.cels.delete(celKey({ layer: layer.id, frame: op.frame }));
      }
      return;
    }
    case "update_frame": {
      const frame = sprite.frames[requireFrameIndex(sprite, op.type, op.frame)];
      requireDuration(op.type, op.durationMs);
      frame.durationMs = op.durationMs;
      return;
    }
    case "link_cels": {
      if (sprite.layers[requireLayerIndex(sprite, op.type, op.layer)].group) {
        throw new MotifError(
          "invalid_argument",
          `link_cels: "${op.layer}" is a group, which has no cels.`,
        );
      }
      if (
        op.frames.length < 2 ||
        new Set(op.frames).size !== op.frames.length
      ) {
        throw new MotifError(
          "invalid_argument",
          "link_cels: give at least two different frames.",
        );
      }
      for (const frame of op.frames) {
        requireFrameIndex(sprite, op.type, frame);
      }
      const source = sprite.cels.get(
        celKey({ layer: op.layer, frame: op.frames[0] }),
      );
      if (!source) {
        throw new MotifError(
          "cel_not_found",
          `link_cels: layer "${op.layer}" has no cel on frame "${op.frames[0]}".`,
        );
      }
      for (const frame of op.frames.slice(1)) {
        sprite.cels.set(celKey({ layer: op.layer, frame }), source);
      }
      const sourceKey = celKey({ layer: op.layer, frame: op.frames[0] });
      const grid = sprite.tilemaps[sourceKey];
      if (grid) {
        setTilemapGrid(sprite, sourceKey, grid);
      }
      return;
    }
    case "unlink_cel": {
      requireLayerIndex(sprite, op.type, op.layer);
      requireFrameIndex(sprite, op.type, op.frame);
      const key = celKey({ layer: op.layer, frame: op.frame });
      const cel = sprite.cels.get(key);
      if (cel && linkedKeys(sprite.cels, key).length > 0) {
        sprite.cels.set(key, { pixels: cel.pixels.slice() });
      }
      return;
    }
    case "move_frame": {
      const from = requireFrameIndex(sprite, op.type, op.frame);
      const to = requirePosition(op.type, op.index, sprite.frames.length - 1);
      if (from === to) {
        return;
      }
      const positions = sprite.tags.map((tag) => ({
        from: sprite.frames.findIndex((frame) => frame.id === tag.fromFrame),
        to: sprite.frames.findIndex((frame) => frame.id === tag.toFrame),
      }));
      const [moved] = sprite.frames.splice(from, 1);
      sprite.frames.splice(to, 0, moved);
      sprite.tags = sprite.tags.map((tag, index) => ({
        ...tag,
        fromFrame: sprite.frames[positions[index].from]?.id ?? tag.fromFrame,
        toFrame: sprite.frames[positions[index].to]?.id ?? tag.toFrame,
      }));
      return;
    }
    case "set_tag": {
      const from = requireFrameIndex(sprite, op.type, op.fromFrame);
      const to = requireFrameIndex(sprite, op.type, op.toFrame);
      if (op.name.trim() === "") {
        throw new MotifError(
          "invalid_argument",
          "set_tag: the tag needs a name.",
        );
      }
      if (from > to) {
        throw new MotifError(
          "invalid_argument",
          `set_tag: fromFrame "${op.fromFrame}" comes after toFrame "${op.toFrame}".`,
        );
      }
      if (
        op.direction !== undefined &&
        !TAG_DIRECTIONS.includes(op.direction)
      ) {
        throw new MotifError(
          "invalid_argument",
          `set_tag: direction must be one of ${TAG_DIRECTIONS.join(", ")}.`,
        );
      }
      const existing = sprite.tags.findIndex(
        (candidate) => candidate.name === op.name,
      );
      const name = op.rename ?? op.name;
      if (name !== op.name) {
        if (name.trim() === "") {
          throw new MotifError(
            "invalid_argument",
            "set_tag: the tag needs a name.",
          );
        }
        if (sprite.tags.some((candidate) => candidate.name === name)) {
          throw new MotifError(
            "invalid_argument",
            `set_tag: there is already a tag "${name}".`,
          );
        }
        sprite.exportTargets = sprite.exportTargets.map((target) =>
          target.tag === op.name ? { ...target, tag: name } : target,
        );
      }
      const direction =
        op.direction ?? sprite.tags[existing]?.direction ?? "forward";
      const userData = sprite.tags[existing]?.userData;
      const tag: Tag = {
        name,
        fromFrame: op.fromFrame,
        toFrame: op.toFrame,
        ...(direction === "forward" ? {} : { direction }),
        ...(userData ? { userData } : {}),
      };
      if (existing >= 0) {
        sprite.tags[existing] = tag;
      } else {
        sprite.tags.push(tag);
      }
      return;
    }
    case "remove_tag": {
      if (!sprite.tags.some((tag) => tag.name === op.name)) {
        throw new MotifError(
          "invalid_argument",
          `remove_tag: no tag "${op.name}". Tags: ${sprite.tags.map((tag) => tag.name).join(", ") || "none"}.`,
        );
      }
      sprite.tags = sprite.tags.filter((tag) => tag.name !== op.name);
      return;
    }
    case "set_slice": {
      const index = sprite.slices.findIndex((slice) => slice.name === op.name);
      const existing = sprite.slices[index];
      const name = (op.rename ?? op.name).trim();
      if (name === "" || name.length > 80) {
        throw new MotifError(
          "invalid_argument",
          "set_slice: the name must be 1 to 80 characters.",
        );
      }
      if (
        name !== op.name &&
        sprite.slices.some((slice) => slice.name === name)
      ) {
        throw new MotifError(
          "invalid_argument",
          `set_slice: there is already a slice "${name}".`,
        );
      }
      const x = op.x ?? existing?.x;
      const y = op.y ?? existing?.y;
      const width = op.width ?? existing?.width;
      const height = op.height ?? existing?.height;
      if (
        x === undefined ||
        y === undefined ||
        width === undefined ||
        height === undefined
      ) {
        throw new MotifError(
          "invalid_argument",
          `set_slice: a new slice needs x, y, width and height.`,
        );
      }
      const whole = (value: number) => Number.isInteger(value);
      if (
        ![x, y, width, height].every(whole) ||
        width < 1 ||
        height < 1 ||
        Math.abs(x) > MAX_SPRITE_SIZE * 2 ||
        Math.abs(y) > MAX_SPRITE_SIZE * 2 ||
        width > MAX_SPRITE_SIZE * 2 ||
        height > MAX_SPRITE_SIZE * 2
      ) {
        throw new MotifError(
          "invalid_argument",
          "set_slice: x and y must be whole numbers, and width and height whole numbers of at least 1.",
        );
      }
      const center =
        op.center === null ? undefined : (op.center ?? existing?.center);
      if (
        center &&
        (![center.x, center.y, center.width, center.height].every(whole) ||
          center.x < 0 ||
          center.y < 0 ||
          center.width < 1 ||
          center.height < 1 ||
          center.x + center.width > width ||
          center.y + center.height > height)
      ) {
        throw new MotifError(
          "invalid_argument",
          `set_slice: the nine-slice center must lie inside the ${width}x${height} slice, relative to its top-left.`,
        );
      }
      const pivot =
        op.pivot === null ? undefined : (op.pivot ?? existing?.pivot);
      if (pivot && ![pivot.x, pivot.y].every(whole)) {
        throw new MotifError(
          "invalid_argument",
          "set_slice: the pivot must be whole numbers.",
        );
      }
      const color =
        op.color !== undefined
          ? normalizeHexColor(op.color).slice(0, 7)
          : existing?.color;
      const slice: Slice = {
        name,
        x,
        y,
        width,
        height,
        ...(center ? { center: { ...center } } : {}),
        ...(pivot ? { pivot: { ...pivot } } : {}),
        ...(color ? { color } : {}),
        ...(existing?.userData ? { userData: existing.userData } : {}),
      };
      const slices = sprite.slices.slice();
      if (index >= 0) {
        slices[index] = slice;
      } else {
        slices.push(slice);
      }
      sprite.slices = slices;
      return;
    }
    case "remove_slice": {
      if (!sprite.slices.some((slice) => slice.name === op.name)) {
        throw new MotifError(
          "invalid_argument",
          `remove_slice: no slice "${op.name}". Slices: ${sprite.slices.map((slice) => slice.name).join(", ") || "none"}.`,
        );
      }
      sprite.slices = sprite.slices.filter((slice) => slice.name !== op.name);
      return;
    }
    case "add_tileset": {
      if (sprite.tilesets.length >= MAX_TILESETS) {
        throw new MotifError(
          "invalid_argument",
          `add_tileset: a sprite holds at most ${MAX_TILESETS} tilesets.`,
        );
      }
      for (const [field, value] of [
        ["tileWidth", op.tileWidth],
        ["tileHeight", op.tileHeight],
      ] as const) {
        if (!Number.isInteger(value) || value < 1 || value > MAX_TILE_SIZE) {
          throw new MotifError(
            "invalid_argument",
            `add_tileset: ${field} must be a whole number from 1 to ${MAX_TILE_SIZE}; got ${value}.`,
          );
        }
      }
      const name = requireName(
        op.type,
        op.name ?? `Tileset ${sprite.nextTilesetNumber}`,
      );
      const tileset: Tileset = {
        id: `T${sprite.nextTilesetNumber}`,
        name,
        tileWidth: op.tileWidth,
        tileHeight: op.tileHeight,
        tiles: [],
      };
      tileset.tiles = [emptyTile(tileset)];
      sprite.tilesets = [...sprite.tilesets, tileset];
      sprite.nextTilesetNumber += 1;
      return;
    }
    case "update_tileset": {
      const tileset = requireTileset(sprite, op.type, op.tileset);
      const name = requireName(op.type, op.name);
      sprite.tilesets = sprite.tilesets.map((candidate) =>
        candidate === tileset ? { ...tileset, name } : candidate,
      );
      return;
    }
    case "remove_tileset": {
      requireTileset(sprite, op.type, op.tileset);
      const user = sprite.layers.find((layer) => layer.tileset === op.tileset);
      if (user) {
        throw new MotifError(
          "invalid_argument",
          `remove_tileset: layer "${user.id}" uses tileset "${op.tileset}". Remove that layer first.`,
        );
      }
      sprite.tilesets = sprite.tilesets.filter(
        (tileset) => tileset.id !== op.tileset,
      );
      return;
    }
    case "set_tile": {
      const tileset = requireTileset(sprite, op.type, op.tileset);
      const size = tileset.tileWidth * tileset.tileHeight;
      if (op.pixels.length !== size) {
        throw new MotifError(
          "invalid_argument",
          `set_tile: a ${tileset.tileWidth}x${tileset.tileHeight} tile needs ${size} pixels; got ${op.pixels.length}.`,
        );
      }
      const tile = op.tile ?? tileset.tiles.length;
      if (!Number.isInteger(tile) || tile < 1 || tile > tileset.tiles.length) {
        throw new MotifError(
          "invalid_argument",
          `set_tile: tile must be from 1 to ${tileset.tiles.length - 1}, or left out for a new tile; tile 0 is always empty. Got ${tile}.`,
        );
      }
      if (tile >= MAX_TILES) {
        throw new MotifError(
          "invalid_argument",
          `set_tile: a tileset holds at most ${MAX_TILES} tiles.`,
        );
      }
      const pixels = op.pixels.map((value) =>
        resolveModeColor(
          sprite.colorMode,
          sprite.palette.colors.length,
          op.type,
          value,
        ),
      );
      const tiles = tileset.tiles.slice();
      tiles[tile] = pixels;
      replaceTileset(sprite, { ...tileset, tiles });
      return;
    }
    case "set_tiles": {
      const tileset = tilesetOfLayer(sprite, op.target.layer);
      getCel(sprite, op.target);
      if (!tileset) {
        throw new MotifError(
          "invalid_argument",
          `set_tiles: layer "${op.target.layer}" is not a tilemap layer.`,
        );
      }
      const { columns, rows } = tilemapSize(sprite, tileset);
      const key = celKey(op.target);
      const grid = (
        sprite.tilemaps[key] ?? new Array<number>(columns * rows).fill(0)
      ).slice();
      for (const cell of op.cells) {
        if (
          !Number.isInteger(cell.column) ||
          !Number.isInteger(cell.row) ||
          cell.column < 0 ||
          cell.row < 0 ||
          cell.column >= columns ||
          cell.row >= rows
        ) {
          throw new MotifError(
            "invalid_argument",
            `set_tiles: cell (${cell.column}, ${cell.row}) is off the ${columns}x${rows} grid.`,
          );
        }
        if (
          !Number.isInteger(cell.tile) ||
          cell.tile < 0 ||
          cell.tile >= tileset.tiles.length
        ) {
          throw new MotifError(
            "invalid_argument",
            `set_tiles: tileset "${tileset.id}" has tiles 0 to ${tileset.tiles.length - 1}; got ${cell.tile}.`,
          );
        }
        if (cell.diagonal && tileset.tileWidth !== tileset.tileHeight) {
          throw new MotifError(
            "invalid_argument",
            "set_tiles: only square tiles can be flipped diagonally or turned a quarter.",
          );
        }
        grid[cell.row * columns + cell.column] = tileCell(cell.tile, cell);
      }
      setTilemapGrid(sprite, key, grid);
      return;
    }
    case "set_sprite_name": {
      const name = op.name.trim();
      if (name === "" || name.length > 80) {
        throw new MotifError(
          "invalid_argument",
          "set_sprite_name: the name must be 1 to 80 characters.",
        );
      }
      sprite.name = name;
      return;
    }
    case "set_color_mode": {
      if (!COLOR_MODES.includes(op.mode)) {
        throw new MotifError(
          "invalid_argument",
          `set_color_mode: mode must be one of ${COLOR_MODES.join(", ")}; got ${JSON.stringify(op.mode)}.`,
        );
      }
      if (op.mode === sprite.colorMode) {
        return;
      }
      // Each cel object converts once, so linked cels stay linked.
      const converted = new Map<Cel, Cel>();
      for (const [key, cel] of sprite.cels) {
        let next = converted.get(cel);
        if (!next) {
          next = {
            pixels: convertPixels(
              cel.pixels,
              sprite.colorMode,
              op.mode,
              sprite.palette.colors,
            ),
          };
          converted.set(cel, next);
        }
        sprite.cels.set(key, next);
      }
      sprite.tilesets = sprite.tilesets.map((tileset) => ({
        ...tileset,
        tiles: tileset.tiles.map((tile) =>
          convertTile(tile, sprite.colorMode, op.mode, sprite.palette.colors),
        ),
      }));
      sprite.colorMode = op.mode;
      return;
    }
    case "resize_canvas": {
      const to = { width: op.width, height: op.height };
      requireCanvasSize(op.type, to);
      const from = { width: sprite.width, height: sprite.height };
      if (to.width === from.width && to.height === from.height) {
        return;
      }
      const offset = anchorOffset(op.anchor ?? "center", from, to);
      // New cel objects, so the patch records the old pixels and the new ones. Linked cels
      // stay linked: each old cel becomes one new cel.
      const resized = new Map<Cel, Cel>();
      for (const [key, cel] of sprite.cels) {
        let next = resized.get(cel);
        if (!next) {
          next = { pixels: resizePixels(cel.pixels, from, to, offset) };
          resized.set(cel, next);
        }
        sprite.cels.set(key, next);
      }
      sprite.width = to.width;
      sprite.height = to.height;
      // Grids that still line up keep their tiles; the others are cut again from the pixels.
      const tilemaps: Record<string, number[]> = {};
      for (const [key, grid] of Object.entries(sprite.tilemaps)) {
        const tileset = tilesetOfLayer(sprite, key.slice(0, key.indexOf(":")));
        const moved =
          tileset && moveTilemapGrid(grid, tileset, from, to, offset);
        if (moved) {
          tilemaps[key] = moved;
        }
      }
      sprite.tilemaps = tilemaps;
      // Slices stay over the same part of the drawing.
      sprite.slices = sprite.slices.map((slice) => ({
        ...slice,
        x: slice.x + offset.x,
        y: slice.y + offset.y,
      }));
      return;
    }
    case "set_export_target": {
      const target = validateExportTarget(sprite, op.target);
      const existing = sprite.exportTargets.findIndex(
        (candidate) => candidate.path === target.path,
      );
      if (existing >= 0) {
        sprite.exportTargets[existing] = target;
      } else {
        sprite.exportTargets.push(target);
      }
      return;
    }
    case "remove_export_target": {
      const before = sprite.exportTargets.length;
      sprite.exportTargets = sprite.exportTargets.filter(
        (target) => target.path !== op.path,
      );
      if (sprite.exportTargets.length === before) {
        throw new MotifError(
          "invalid_argument",
          `remove_export_target: no export target at "${op.path}". Targets: ${sprite.exportTargets.map((target) => target.path).join(", ") || "none"}.`,
        );
      }
      return;
    }
    default: {
      const unknown: never = op;
      throw new MotifError(
        "invalid_argument",
        `Unknown op type: ${JSON.stringify((unknown as { type?: unknown }).type)}.`,
      );
    }
  }
}

/** The link a snapshot records, pointing where possible at a cel the other side also has. */
function linkField(
  cels: ReadonlyMap<CelKey, Cel>,
  key: CelKey,
  other: ReadonlyMap<CelKey, Cel>,
): { linkedTo?: CelKey } {
  const cel = cels.get(key);
  const linkedTo = linkTarget(
    cels,
    key,
    (partner) => other.get(partner) === cel,
  );
  return linkedTo ? { linkedTo } : {};
}

export function applyStructureOp(
  sprite: Sprite,
  op: StructureOp,
): StructurePatch | null {
  return applyStructureChange(sprite, () => mutate(sprite, op));
}

/**
 * Draws on a tilemap layer: the op draws on a copy of the cel, and each pixel it changes
 * is written into the tile under it, so every place that tile is used changes too. Drawing
 * on an empty cell starts a new tile there.
 */
export function applyTilemapPixelOp(
  sprite: Sprite,
  op: PixelOp,
  clip?: Parameters<typeof applyPixelOp>[2],
): StructurePatch | null {
  const cel = getCel(sprite, op.target);
  const key = celKey(op.target);
  const scratch: Sprite = {
    ...sprite,
    cels: new Map([[key, { pixels: cel.pixels.slice() }]]),
  };
  const drawn = applyPixelOp(scratch, op, clip);
  if (!drawn) {
    return null;
  }
  return applyStructureChange(sprite, () => drawIntoTiles(sprite, key, drawn));
}

function drawIntoTiles(sprite: Sprite, key: CelKey, drawn: PixelPatch): void {
  const layerId = key.slice(0, key.indexOf(":"));
  const tileset = tilesetOfLayer(sprite, layerId);
  if (!tileset) {
    return;
  }
  const { columns, rows } = tilemapSize(sprite, tileset);
  const { tileWidth, tileHeight } = tileset;
  const grid = (
    sprite.tilemaps[key] ?? new Array<number>(columns * rows).fill(0)
  ).slice();
  const tiles = tileset.tiles.slice();
  const copied = new Set<number>();
  const { rect } = drawn;
  for (let row = 0; row < rect.height; row++) {
    for (let column = 0; column < rect.width; column++) {
      const offset = row * rect.width + column;
      const value = drawn.after[offset];
      if (value === drawn.before[offset]) {
        continue;
      }
      const x = rect.x + column;
      const y = rect.y + row;
      const cell =
        Math.floor(y / tileHeight) * columns + Math.floor(x / tileWidth);
      const placed = grid[cell];
      let tile = tileId(placed);
      if (tile === 0) {
        if (value === 0) {
          continue;
        }
        if (tiles.length >= MAX_TILES) {
          throw new MotifError(
            "invalid_argument",
            `A tileset holds at most ${MAX_TILES} tiles; tileset "${tileset.id}" is full.`,
          );
        }
        tile = tiles.length;
        tiles.push(emptyTile(tileset));
        copied.add(tile);
        grid[cell] = tile;
      } else if (!copied.has(tile)) {
        tiles[tile] = tiles[tile].slice();
        copied.add(tile);
      }
      tiles[tile][
        tilePixelIndex(
          placed,
          x % tileWidth,
          y % tileHeight,
          tileWidth,
          tileHeight,
        )
      ] = value;
    }
  }
  replaceTileset(sprite, { ...tileset, tiles });
  setTilemapGrid(sprite, key, grid);
}

/** User data goes with its cel when the layer or frame is removed. */
function dropStaleCelUserData(sprite: Sprite): void {
  const entries = Object.entries(sprite.celUserData ?? {});
  const kept = entries.filter(([key]) => sprite.cels.has(key as CelKey));
  if (kept.length < entries.length) {
    sprite.celUserData = Object.fromEntries(kept);
  }
}

/**
 * Runs a change to the sprite's structure and returns the patch that undoes it, or null
 * when nothing changed. Tilemap cels are drawn again from their grids first.
 */
function applyStructureChange(
  sprite: Sprite,
  change: () => void,
): StructurePatch | null {
  const before = captureStructure(sprite);
  const celsBefore = new Map<CelKey, Cel>(sprite.cels);
  change();
  syncTilemaps(sprite);
  dropStaleCelUserData(sprite);
  const after = captureStructure(sprite);

  // A cel replaced by a new object (as a resize does) counts as removed and added.
  const celsAdded: CelSnapshot[] = [];
  for (const [key, cel] of sprite.cels) {
    if (celsBefore.get(key) !== cel) {
      celsAdded.push({
        key,
        pixels: cel.pixels.slice(),
        ...linkField(sprite.cels, key, celsBefore),
      });
    }
  }
  const celsRemoved: CelSnapshot[] = [];
  for (const [key, cel] of celsBefore) {
    if (sprite.cels.get(key) !== cel) {
      celsRemoved.push({
        key,
        pixels: cel.pixels.slice(),
        ...linkField(celsBefore, key, sprite.cels),
      });
    }
  }
  if (
    structuresEqual(before, after) &&
    celsAdded.length === 0 &&
    celsRemoved.length === 0
  ) {
    return null;
  }
  return { kind: "structure", before, after, celsAdded, celsRemoved };
}

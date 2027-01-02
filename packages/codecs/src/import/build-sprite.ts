import {
  type BlendMode,
  blankPixels,
  type Cel,
  type CelKey,
  type ColorMode,
  celKey,
  createSprite,
  emptyTile,
  type Frame,
  type Layer,
  MAX_FRAMES,
  MAX_LAYERS,
  MAX_PALETTE_SIZE,
  MAX_SPRITE_SIZE,
  MotifError,
  packRgba,
  type Slice,
  syncTilemaps,
  type Tag,
  type TagDirection,
  type UserData,
  validateLayerTree,
} from "@motif/core";
import { indexColors } from "./index-colors";
import type { RgbaPatch } from "./rgba-patch";
import type { ImportOptions, ImportResult } from "./types";
import type { ImportWarnings } from "./warnings";

const MIN_DURATION_MS = 1;
const MAX_DURATION_MS = 60_000;

/** The same DraftCel object on several frames of a layer imports as linked cels. */
export interface DraftCel {
  patch: RgbaPatch;
  /** 0 to 1. */
  opacity: number;
}

export interface DraftLayer {
  name: string;
  visible: boolean;
  /** 0 to 1. */
  opacity: number;
  blendMode?: BlendMode;
  /** A group: it has no cels, and layers name it as their parent. */
  group?: boolean;
  /** Index of the enclosing group in the draft's layers, which must sit above this one. */
  parent?: number;
  /** A group that is always composited on its own first. */
  isolated?: boolean;
  userData?: UserData;
  /** See Layer.asepriteFlags. */
  asepriteFlags?: number;
  /** The cels' user data, one entry per frame. */
  celUserData?: (UserData | undefined)[];
  /** A reference layer: shown for tracing, left out of exports. */
  reference?: boolean;
  /**
   * A tilemap layer: index into the draft's `tilesets`. Its cels are given as pixels and
   * cut into that tileset's tiles.
   */
  tileset?: number;
  /** One entry per frame; undefined for an empty cel. */
  cels: (DraftCel | undefined)[];
}

export interface DraftTag {
  name: string;
  /** Zero-based, inclusive. */
  from: number;
  to: number;
  direction?: TagDirection;
  userData?: UserData;
}

/** A decoded file in format-neutral terms, ready to become a Motif sprite. */
export interface SpriteDraft {
  /** Format name for messages, such as "Aseprite". */
  format: string;
  width: number;
  height: number;
  /** Bottom layer first. */
  layers: DraftLayer[];
  frameDurationsMs: number[];
  tags: DraftTag[];
  /** Named regions, kept as they are (names made unique). */
  slices?: Slice[];
  /** Tilesets that tilemap layers name by index. */
  tilesets?: {
    name: string;
    tileWidth: number;
    tileHeight: number;
    userData?: UserData;
  }[];
  userData?: UserData;
  /** See Sprite.externalFiles. */
  externalFiles?: string;
  /** See Sprite.colorNames. */
  colorNames?: Record<string, string[]>;
  /** The file's own palette, in order, to keep ahead of any other colours. */
  paletteSeed: string[];
  /** Set for a file whose pixels hold their own colours: the sprite gets this mode. */
  colorMode?: "rgb" | "grayscale";
  /**
   * Without `colorMode`, the colours are gathered into a palette (an indexed sprite). With
   * `directWhenTooMany`, a drawing with more colours than a palette holds becomes a sprite in
   * that direct colour mode, which keeps every colour, with `swatches` as its palette.
   */
  directWhenTooMany?: "rgb" | "grayscale";
  /** The swatches of such a direct-colour sprite; defaults to `paletteSeed`. */
  swatches?: string[];
}

function validateDraft(draft: SpriteDraft): void {
  const { format, width, height } = draft;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_SPRITE_SIZE ||
    height > MAX_SPRITE_SIZE
  ) {
    throw new MotifError(
      "invalid_argument",
      `This ${format} file is ${width}x${height} pixels; Motif sprites can be from 1x1 to ${MAX_SPRITE_SIZE}x${MAX_SPRITE_SIZE}.`,
    );
  }
  if (draft.frameDurationsMs.length === 0) {
    throw new MotifError(
      "invalid_argument",
      `This ${format} file has no frames.`,
    );
  }
  if (draft.frameDurationsMs.length > MAX_FRAMES) {
    throw new MotifError(
      "invalid_argument",
      `This ${format} file has ${draft.frameDurationsMs.length} frames; Motif sprites can have at most ${MAX_FRAMES}.`,
    );
  }
  if (draft.layers.length > MAX_LAYERS) {
    throw new MotifError(
      "invalid_argument",
      `This ${format} file has ${draft.layers.length} layers counting groups; Motif sprites can have at most ${MAX_LAYERS}.`,
    );
  }
}

/** Motif has no per-cel opacity: one shared value folds into the layer, mixed values are dropped. */
function foldCelOpacity(layer: DraftLayer, warnings: ImportWarnings): number {
  const opacities = new Set<number>();
  for (const cel of layer.cels) {
    if (cel) {
      opacities.add(cel.opacity);
    }
  }
  if (opacities.size === 1) {
    return layer.opacity * [...opacities][0];
  }
  if (opacities.size > 1) {
    warnings.add(
      `Layer "${layer.name}" has cels with different opacities. Motif has no per-cel opacity, so those cels were imported at the layer's opacity.`,
    );
  }
  return layer.opacity;
}

function frameDurations(
  durations: number[],
  warnings: ImportWarnings,
): number[] {
  const adjusted: number[] = [];
  const result = durations.map((duration, index) => {
    const rounded = Number.isFinite(duration) ? Math.round(duration) : 0;
    const clamped = Math.min(
      MAX_DURATION_MS,
      Math.max(MIN_DURATION_MS, rounded),
    );
    if (clamped !== rounded) {
      adjusted.push(index + 1);
    }
    return clamped;
  });
  if (adjusted.length > 0) {
    const listed = adjusted.slice(0, 10).join(", ");
    warnings.add(
      `Motif frame durations run from ${MIN_DURATION_MS} to ${MAX_DURATION_MS} ms; frame${adjusted.length > 1 ? "s" : ""} ${listed}${adjusted.length > 10 ? " and others" : ""} were adjusted to fit.`,
    );
  }
  return result;
}

function buildTags(
  tags: DraftTag[],
  frames: Frame[],
  warnings: ImportWarnings,
): Tag[] {
  const result: Tag[] = [];
  const taken = new Set<string>();
  for (const tag of tags) {
    const base = tag.name.trim() || "Tag";
    const from = Math.max(0, tag.from);
    const to = Math.min(frames.length - 1, tag.to);
    if (from > to) {
      warnings.add(
        `Tag "${base}" covers no frames that exist, so it was left out.`,
      );
      continue;
    }
    let name = base;
    for (let suffix = 2; taken.has(name); suffix++) {
      name = `${base} ${suffix}`;
    }
    if (name !== base) {
      warnings.add(
        `More than one tag was named "${base}"; this one is now "${name}".`,
      );
    } else if (tag.name.trim() === "") {
      warnings.add(`A tag had no name; it is now "${name}".`);
    }
    taken.add(name);
    result.push({
      name,
      fromFrame: frames[from].id,
      toFrame: frames[to].id,
      ...(tag.direction && tag.direction !== "forward"
        ? { direction: tag.direction }
        : {}),
      ...(tag.userData ? { userData: tag.userData } : {}),
    });
  }
  return result;
}

/** Distinct visible colours across the patches (stopping once past a palette's worth). */
function countColors(patches: Iterable<RgbaPatch>): number {
  const seen = new Set<number>();
  for (const { rgba } of patches) {
    for (let offset = 0; offset < rgba.length; offset += 4) {
      if (rgba[offset + 3] !== 0) {
        seen.add(
          packRgba(
            rgba[offset],
            rgba[offset + 1],
            rgba[offset + 2],
            rgba[offset + 3],
          ),
        );
        if (seen.size >= MAX_PALETTE_SIZE) {
          return seen.size;
        }
      }
    }
  }
  return seen.size;
}

/** Turns a draft into a sprite: indexes the colours and fills in every layer x frame cel. */
export function buildSprite(
  draft: SpriteDraft,
  options: ImportOptions,
  warnings: ImportWarnings,
): ImportResult {
  validateDraft(draft);
  const { width, height } = draft;
  // A cel at zero opacity shows nothing, so it imports as an empty cel.
  const visibleCels = (layer: DraftLayer): DraftLayer => ({
    ...layer,
    cels: layer.cels.map((cel) => (cel && cel.opacity > 0 ? cel : undefined)),
  });
  const draftLayers: DraftLayer[] = draft.layers.some((layer) => !layer.group)
    ? draft.layers.map(visibleCels)
    : [
        {
          name: "Layer 1",
          visible: true,
          opacity: 1,
          cels: draft.frameDurationsMs.map(() => undefined),
        },
      ];

  const patches = new Set<RgbaPatch>();
  for (const layer of draftLayers) {
    for (const cel of layer.cels) {
      if (cel) {
        patches.add(cel.patch);
      }
    }
  }
  const tooMany =
    draft.colorMode === undefined &&
    draft.directWhenTooMany !== undefined &&
    countColors(patches) > MAX_PALETTE_SIZE - 1;
  const directMode =
    draft.colorMode ?? (tooMany ? draft.directWhenTooMany : undefined);
  const direct = directMode !== undefined;
  const colorMode: ColorMode = directMode ?? "indexed";
  if (tooMany) {
    warnings.add(
      `The pixels use more than the ${MAX_PALETTE_SIZE - 1} colours a Motif palette holds besides transparent, so the sprite was opened in ${colorMode === "rgb" ? "RGB" : "grayscale"} colour mode to keep them all.`,
    );
  }
  const swatches = (draft.swatches ?? draft.paletteSeed).filter(
    (color) => !color.endsWith("00") || color.length !== 9,
  );
  if (direct && swatches.length > MAX_PALETTE_SIZE - 1) {
    warnings.add(
      `The palette had ${swatches.length} colours; Motif keeps the first ${MAX_PALETTE_SIZE - 1}. The pixels keep their own colours.`,
    );
  }
  const indexed = direct
    ? {
        colors: swatches.slice(0, MAX_PALETTE_SIZE - 1),
        indices: new Map<RgbaPatch, Uint8Array>(),
      }
    : indexColors([...patches], draft.paletteSeed, warnings);

  const sprite = createSprite({
    id: options.id,
    name: options.name,
    width,
    height,
    palette: indexed.colors,
    colorMode,
  });
  const frames: Frame[] = frameDurations(draft.frameDurationsMs, warnings).map(
    (durationMs, index) => ({ id: `F${index + 1}`, durationMs }),
  );
  const layers: Layer[] = draftLayers.map((layer, index) => ({
    id: `L${index + 1}`,
    name: layer.name,
    visible: layer.visible,
    opacity: Math.min(
      1,
      Math.max(
        0,
        layer.group ? layer.opacity : foldCelOpacity(layer, warnings),
      ),
    ),
    ...(layer.blendMode && layer.blendMode !== "normal"
      ? { blendMode: layer.blendMode }
      : {}),
    ...(layer.group ? { group: true } : {}),
    ...(layer.isolated ? { isolated: true } : {}),
    ...(layer.reference ? { reference: true } : {}),
    ...(layer.tileset !== undefined && draft.tilesets?.[layer.tileset]
      ? { tileset: `T${layer.tileset + 1}` }
      : {}),
    ...(layer.parent !== undefined && layer.parent >= 0
      ? { parent: `L${layer.parent + 1}` }
      : {}),
    ...(layer.userData ? { userData: layer.userData } : {}),
    ...(layer.asepriteFlags !== undefined
      ? { asepriteFlags: layer.asepriteFlags }
      : {}),
  }));
  validateLayerTree(layers, "import");
  const cels = new Map<CelKey, Cel>();
  draftLayers.forEach((draftLayer, layerIndex) => {
    if (draftLayer.group) {
      return;
    }
    const built = new Map<DraftCel, Cel>();
    frames.forEach((frame, frameIndex) => {
      const cel = draftLayer.cels[frameIndex];
      const key = celKey({ layer: layers[layerIndex].id, frame: frame.id });
      const linked = cel && built.get(cel);
      if (linked) {
        cels.set(key, linked);
        return;
      }
      const pixels = blankPixels(colorMode, width * height);
      if (cel && direct) {
        const {
          x,
          y,
          width: patchWidth,
          height: patchHeight,
          rgba,
        } = cel.patch;
        for (let row = 0; row < patchHeight; row++) {
          for (let column = 0; column < patchWidth; column++) {
            const offset = (row * patchWidth + column) * 4;
            pixels[(y + row) * width + x + column] = packRgba(
              rgba[offset],
              rgba[offset + 1],
              rgba[offset + 2],
              rgba[offset + 3],
            );
          }
        }
      }
      const source = cel && !direct && indexed.indices.get(cel.patch);
      if (cel && source) {
        const { x, y, width: patchWidth, height: patchHeight } = cel.patch;
        for (let row = 0; row < patchHeight; row++) {
          pixels.set(
            source.subarray(row * patchWidth, (row + 1) * patchWidth),
            (y + row) * width + x,
          );
        }
      }
      const made = { pixels };
      if (cel) {
        built.set(cel, made);
      }
      cels.set(key, made);
    });
  });

  sprite.layers = layers;
  sprite.frames = frames;
  sprite.cels = cels;
  sprite.tags = buildTags(draft.tags, frames, warnings);
  const sliceNames = new Set<string>();
  sprite.slices = (draft.slices ?? []).flatMap((slice) => {
    if (slice.width < 1 || slice.height < 1 || sliceNames.has(slice.name)) {
      warnings.add(
        `Slice "${slice.name}" was left out: it is empty or its name is used twice.`,
      );
      return [];
    }
    sliceNames.add(slice.name);
    return [slice];
  });
  sprite.tilesets = (draft.tilesets ?? []).map((tileset, index) => ({
    id: `T${index + 1}`,
    name: tileset.name.trim().slice(0, 80) || `Tileset ${index + 1}`,
    tileWidth: tileset.tileWidth,
    tileHeight: tileset.tileHeight,
    tiles: [emptyTile(tileset)],
    ...(tileset.userData ? { userData: tileset.userData } : {}),
  }));
  sprite.nextTilesetNumber = sprite.tilesets.length + 1;
  // Cuts each tilemap layer's cels into tiles.
  syncTilemaps(sprite);
  const celUserData = draftLayers.flatMap((layer, layerIndex) =>
    (layer.celUserData ?? []).flatMap((data, frameIndex) =>
      data
        ? [
            [
              celKey({
                layer: layers[layerIndex].id,
                frame: frames[frameIndex].id,
              }),
              data,
            ] as const,
          ]
        : [],
    ),
  );
  if (celUserData.length > 0) {
    sprite.celUserData = Object.fromEntries(celUserData);
  }
  if (draft.userData) {
    sprite.userData = draft.userData;
  }
  if (draft.externalFiles) {
    sprite.externalFiles = draft.externalFiles;
  }
  if (draft.colorNames) {
    sprite.colorNames = draft.colorNames;
  }
  sprite.nextLayerNumber = layers.length + 1;
  sprite.nextFrameNumber = frames.length + 1;
  return { sprite, warnings: warnings.list() };
}

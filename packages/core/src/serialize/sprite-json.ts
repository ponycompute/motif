import { MotifError } from "../errors";
import {
  COLOR_MODES,
  type ColorMode,
  type PixelData,
} from "../sprite/color-mode";
import type {
  Cel,
  CelKey,
  ExportTarget,
  Frame,
  Layer,
  Slice,
  Sprite,
  Tag,
  UserData,
} from "../sprite/sprite";
import { copyTileset, type Tileset } from "../sprite/tilemap";
import { copySlice } from "../structure/structure";
import { base64ToPixels, pixelsToBase64 } from "./pixel-base64";

/** A sprite as plain JSON, for the wire and for autosave. Cel pixels are base64. */
export interface SpriteJson {
  version: 1;
  id: string;
  name: string;
  width: number;
  height: number;
  /** Absent in documents saved before colour modes, which are all indexed. */
  colorMode?: ColorMode;
  palette: string[];
  layers: Layer[];
  frames: Frame[];
  /** Pixels of each cel, except linked cels, which are listed in `links` instead. */
  cels: Record<string, string>;
  /** Linked cels: each key here shares the pixels of the cel under its value. */
  links?: Record<string, string>;
  tags: Tag[];
  /** Absent in documents saved before slices existed. */
  slices?: Slice[];
  /** Absent in documents without tilemaps. */
  tilesets?: Tileset[];
  /** Tilemap cels' grids by cel key; see Sprite.tilemaps. */
  tilemaps?: Record<string, number[]>;
  nextTilesetNumber?: number;
  /** Kept from an opened file, and absent when it had none. See Sprite. */
  userData?: UserData;
  celUserData?: Record<string, UserData>;
  externalFiles?: string;
  colorNames?: Record<string, string[]>;
  /** Absent in documents saved before export targets existed. */
  exportTargets?: ExportTarget[];
  nextLayerNumber: number;
  nextFrameNumber: number;
}

type KeptFileField =
  | "userData"
  | "celUserData"
  | "externalFiles"
  | "colorNames";

/** What a sprite or its JSON keeps from the file it was opened from, outside its parts. */
function keptFileFields(
  from: Pick<Sprite, KeptFileField>,
): Pick<Sprite, KeptFileField> {
  return {
    ...(from.userData ? { userData: from.userData } : {}),
    ...(from.celUserData && Object.keys(from.celUserData).length > 0
      ? { celUserData: { ...from.celUserData } }
      : {}),
    ...(from.externalFiles ? { externalFiles: from.externalFiles } : {}),
    ...(from.colorNames ? { colorNames: from.colorNames } : {}),
  };
}

export function serializeSprite(sprite: Sprite): SpriteJson {
  return serializeSpriteWith(sprite, pixelsToBase64);
}

/** {@link serializeSprite} with each cel's pixels encoded by `encode` instead. */
export function serializeSpriteWith<Encoded>(
  sprite: Sprite,
  encode: (pixels: PixelData) => Encoded,
): Omit<SpriteJson, "cels"> & { cels: Record<string, Encoded> } {
  const cels: Record<string, Encoded> = {};
  const links: Record<string, string> = {};
  const roots = new Map<Cel, CelKey>();
  for (const [key, cel] of sprite.cels) {
    const root = roots.get(cel);
    if (root) {
      links[key] = root;
    } else {
      roots.set(cel, key);
      cels[key] = encode(cel.pixels);
    }
  }
  return {
    version: 1,
    id: sprite.id,
    name: sprite.name,
    width: sprite.width,
    height: sprite.height,
    // Indexed is the default, so files from before colour modes read the same.
    ...(sprite.colorMode === "indexed" ? {} : { colorMode: sprite.colorMode }),
    palette: [...sprite.palette.colors],
    layers: sprite.layers.map((layer) => ({ ...layer })),
    frames: sprite.frames.map((frame) => ({ ...frame })),
    cels,
    ...(Object.keys(links).length > 0 ? { links } : {}),
    tags: sprite.tags.map((tag) => ({ ...tag })),
    ...(sprite.slices.length > 0
      ? { slices: sprite.slices.map(copySlice) }
      : {}),
    ...(sprite.tilesets.length > 0
      ? {
          tilesets: sprite.tilesets.map(copyTileset),
          tilemaps: { ...sprite.tilemaps },
          nextTilesetNumber: sprite.nextTilesetNumber,
        }
      : {}),
    ...keptFileFields(sprite),
    exportTargets: sprite.exportTargets.map((target) => ({ ...target })),
    nextLayerNumber: sprite.nextLayerNumber,
    nextFrameNumber: sprite.nextFrameNumber,
  };
}

export function deserializeSprite(json: SpriteJson): Sprite {
  if (json.version !== 1) {
    throw new MotifError(
      "invalid_argument",
      `Unsupported sprite version ${String(json.version)}.`,
    );
  }
  const colorMode = json.colorMode ?? "indexed";
  if (!COLOR_MODES.includes(colorMode)) {
    throw new MotifError(
      "invalid_argument",
      `Unknown colour mode ${JSON.stringify(colorMode)}.`,
    );
  }
  const cels = new Map<CelKey, { pixels: PixelData }>();
  for (const [key, encoded] of Object.entries(json.cels)) {
    const pixels = base64ToPixels(encoded, colorMode);
    if (pixels.length !== json.width * json.height) {
      throw new MotifError(
        "invalid_argument",
        `Cel ${key} has ${pixels.length} pixels; a ${json.width}x${json.height} sprite needs ${json.width * json.height}.`,
      );
    }
    cels.set(key as CelKey, { pixels });
  }
  for (const [key, root] of Object.entries(json.links ?? {})) {
    const cel = cels.get(root as CelKey);
    if (!cel) {
      throw new MotifError(
        "invalid_argument",
        `Cel ${key} is linked to ${root}, which has no pixels.`,
      );
    }
    cels.set(key as CelKey, cel);
  }
  return {
    id: json.id,
    name: json.name,
    width: json.width,
    height: json.height,
    colorMode,
    palette: { colors: [...json.palette] },
    layers: json.layers.map((layer) => ({ ...layer })),
    frames: json.frames.map((frame) => ({ ...frame })),
    cels,
    tags: json.tags.map((tag) => ({ ...tag })),
    slices: (json.slices ?? []).map(copySlice),
    tilesets: (json.tilesets ?? []).map(copyTileset),
    tilemaps: { ...json.tilemaps },
    nextTilesetNumber:
      json.nextTilesetNumber ?? (json.tilesets?.length ?? 0) + 1,
    ...keptFileFields(json),
    exportTargets: (json.exportTargets ?? []).map((target) => ({
      ...target,
    })),
    nextLayerNumber: json.nextLayerNumber,
    nextFrameNumber: json.nextFrameNumber,
  };
}

import { MotifError } from "../errors";
import { normalizeHexColor } from "../palette/color";
import { blankPixels, type ColorMode, type PixelData } from "./color-mode";
import type { Tileset } from "./tilemap";

/** Palette index 0 is always transparent. */
export const TRANSPARENT = 0;
export const TRANSPARENT_COLOR = "#00000000";
export const MAX_PALETTE_SIZE = 256;
export const MAX_SPRITE_SIZE = 1024;

export interface Palette {
  /** `colors[i]` is the colour of palette index `i`; `colors[0]` is the transparent slot. */
  colors: string[];
}

/** How a layer's colours mix with what is under it. Absent means normal. */
export type BlendMode =
  | "normal"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "color_dodge"
  | "color_burn"
  | "hard_light"
  | "soft_light"
  | "difference"
  | "exclusion"
  | "hue"
  | "saturation"
  | "color"
  | "luminosity"
  | "addition"
  | "subtract"
  | "divide";

export const BLEND_MODES: readonly BlendMode[] = [
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color_dodge",
  "color_burn",
  "hard_light",
  "soft_light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
  "addition",
  "subtract",
  "divide",
];

/**
 * Notes another editor attached to part of the sprite: a layer, cel, tag, slice, tileset or
 * the sprite itself. Motif does not use them; it keeps them so a file saved again still has
 * them. Treat as read-only, because copies share it.
 */
export interface UserData {
  text?: string;
  /** "#rrggbb" or "#rrggbbaa". */
  color?: string;
  /** Named properties as the .aseprite format stores them, base64. */
  properties?: string;
}

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  /** 0 to 1. */
  opacity: number;
  /** Absent means normal. */
  blendMode?: BlendMode;
  /**
   * A group holds the layers listed directly under it whose `parent` is its id, and has no
   * cels of its own. Its visibility and opacity apply to everything in it. At full opacity
   * with normal blending its layers blend straight onto what is below; otherwise they are
   * composited together first, then laid down as one image (see `compositesSeparately`).
   */
  group?: boolean;
  /**
   * A group that is always composited on its own first, even at full opacity with normal
   * blending, so blend modes inside it do not reach what is below the group.
   */
  isolated?: boolean;
  /** The group this layer is in; absent at the top level. */
  parent?: string;
  /**
   * A reference layer holds a picture to trace or compare against. The editor shows it, but
   * it is left out of exports, screenshots and the flattened image.
   */
  reference?: boolean;
  /**
   * A tilemap layer: its cels are grids of this tileset's tiles (see `Sprite.tilemaps`),
   * drawn into its pixels. Drawing on it edits the tiles under the brush.
   */
  tileset?: string;
  userData?: UserData;
  /**
   * Layer flags of the .aseprite file that mean nothing in Motif (locked, background,
   * collapsed and so on), as that format numbers them, to write back. Absent when they are
   * the format's usual ones.
   */
  asepriteFlags?: number;
}

/** Whether a group's layers are composited together first, then laid down as one image. */
export function compositesSeparately(group: Layer): boolean {
  return (
    group.isolated === true ||
    group.opacity < 1 ||
    (group.blendMode ?? "normal") !== "normal"
  );
}

/**
 * A named region of the sprite, as game engines read from sprite sheet data: a UI panel's
 * nine-slice, a hit box, or where a character's feet are.
 */
export interface Slice {
  name: string;
  /** In sprite pixels. It may reach past the canvas. */
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * Nine-slice: the middle part that stretches, relative to the slice's top-left. The
   * corners outside it keep their size and the edges stretch one way.
   */
  center?: { x: number; y: number; width: number; height: number };
  /** The point the sprite is placed and turned by, relative to the slice's top-left. */
  pivot?: { x: number; y: number };
  /** How the editor draws the slice, "#rrggbb". */
  color?: string;
  userData?: UserData;
}

export interface Frame {
  id: string;
  durationMs: number;
}

export interface Cel {
  /**
   * One value per pixel, row-major, `width * height` long: a palette index in an indexed
   * sprite (Uint8Array), an RGBA word in an rgb or grayscale one (Uint32Array).
   */
  pixels: PixelData;
}

/** The order a tag's frames play in; ping-pong runs forward, then back. */
export type TagDirection = "forward" | "reverse" | "pingpong";

export const TAG_DIRECTIONS: readonly TagDirection[] = [
  "forward",
  "reverse",
  "pingpong",
];

export interface Tag {
  name: string;
  fromFrame: string;
  toFrame: string;
  /** Absent means forward, as in documents saved before tags had a direction. */
  direction?: TagDirection;
  userData?: UserData;
}

/**
 * Frame positions in the order a run from `from` to `to` (inclusive) plays once, looping
 * back to the first. A ping-pong does not repeat its end frames when it turns around.
 */
export function playOrder(
  from: number,
  to: number,
  direction: TagDirection = "forward",
): number[] {
  const forward: number[] = [];
  for (let index = from; index <= to; index++) {
    forward.push(index);
  }
  if (direction === "reverse") {
    return forward.reverse();
  }
  if (direction === "pingpong") {
    return [...forward, ...forward.slice(1, -1).reverse()];
  }
  return forward;
}

/** Where `export` and `motif export` write the sprite in the user's project. */
export interface ExportTarget {
  format: "png" | "spritesheet" | "gif" | "aseprite" | "tileset";
  /**
   * Relative to the project root; ends in .png, .gif for "gif", or .aseprite or .ase for
   * "aseprite". Identifies the target.
   */
  path: string;
  /** png, spritesheet and gif: whole-number enlargement. Defaults to 1. */
  scale?: number;
  /** spritesheet and gif: only this tag's frames. */
  tag?: string;
  /** png: the frame to write. Defaults to the first. */
  frame?: string;
  /** spritesheet and tileset: cells per row. Defaults to one row for a sheet. */
  columns?: number;
  /** spritesheet: cut each cell down to its drawn pixels. */
  trim?: boolean;
  /** spritesheet: transparent pixels between cells and around the edge. */
  padding?: number;
  /** spritesheet: "rows" (the default) or "packed" into a near-square sheet. */
  layout?: "rows" | "packed";
  /** spritesheet: cells that look the same share one rectangle. */
  mergeDuplicates?: boolean;
  /** spritesheet: one cell per visible layer per frame. */
  splitLayers?: boolean;
  /** tileset: which tileset ("T1"). Defaults to the first. */
  tileset?: string;
}

export type CelKey = `${string}:${string}`;

export interface CelTarget {
  layer: string;
  frame: string;
}

export interface Sprite {
  id: string;
  name: string;
  width: number;
  height: number;
  colorMode: ColorMode;
  /** Indexed: the colours pixels name. RGB and grayscale: swatches to pick from. */
  palette: Palette;
  /** Bottom layer first. */
  layers: Layer[];
  frames: Frame[];
  cels: Map<CelKey, Cel>;
  tags: Tag[];
  slices: Slice[];
  tilesets: Tileset[];
  /**
   * Each tilemap layer cel's grid, by cel key: tile indices row by row, 0 for an empty
   * cell, `ceil(width / tileWidth) * ceil(height / tileHeight)` long. Linked cels have
   * equal grids. Treat each array as read-only; an edit replaces it.
   */
  tilemaps: Record<string, number[]>;
  /** The sprite's own user data. */
  userData?: UserData;
  /** User data of cels, by cel key. */
  celUserData?: Record<string, UserData>;
  /**
   * The .aseprite file's list of external files, as the format stores it, base64. Properties
   * in user data name the extension they belong to by its entry here.
   */
  externalFiles?: string;
  /**
   * Names the opened file gave its palette colours, by colour. A colour listed more than once
   * in the palette has a name for each, in order, "" for none.
   */
  colorNames?: Record<string, string[]>;
  exportTargets: ExportTarget[];
  /** Counters behind the short, stable ids ("L1", "F1", "T1") that agents address. */
  nextLayerNumber: number;
  nextFrameNumber: number;
  nextTilesetNumber: number;
}

export interface CreateSpriteOptions {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Colours for palette indices 1..n. Index 0 (transparent) is added for you. */
  palette: readonly string[];
  /** Defaults to indexed. */
  colorMode?: ColorMode;
}

export const DEFAULT_FRAME_DURATION_MS = 100;

/** The colours a new document starts with: greys, then a small rainbow and skin tones. */
export const DEFAULT_PALETTE: readonly string[] = [
  "#000000",
  "#ffffff",
  "#8b8b8b",
  "#4a4a4a",
  "#e03c32",
  "#f28c28",
  "#f6d743",
  "#6abe30",
  "#2f7d32",
  "#3fa7d6",
  "#2c4fa3",
  "#7b3fa0",
  "#e37bb5",
  "#8a5a2b",
  "#f0c9a0",
];

export function celKey(target: CelTarget): CelKey {
  return `${target.layer}:${target.frame}`;
}

export function createPalette(colors: readonly string[]): Palette {
  if (colors.length + 1 > MAX_PALETTE_SIZE) {
    throw new MotifError(
      "invalid_argument",
      `A palette holds at most ${MAX_PALETTE_SIZE - 1} colours plus transparent; got ${colors.length}.`,
    );
  }
  return { colors: [TRANSPARENT_COLOR, ...colors.map(normalizeHexColor)] };
}

/** Creates a sprite with one empty layer ("L1") and one frame ("F1"). */
export function createSprite(options: CreateSpriteOptions): Sprite {
  for (const [name, value] of [
    ["width", options.width],
    ["height", options.height],
  ] as const) {
    if (!Number.isInteger(value) || value < 1 || value > MAX_SPRITE_SIZE) {
      throw new MotifError(
        "invalid_argument",
        `Sprite ${name} must be an integer from 1 to ${MAX_SPRITE_SIZE}; got ${value}.`,
      );
    }
  }
  const layer: Layer = { id: "L1", name: "Layer 1", visible: true, opacity: 1 };
  const frame: Frame = { id: "F1", durationMs: DEFAULT_FRAME_DURATION_MS };
  const sprite: Sprite = {
    id: options.id,
    name: options.name,
    width: options.width,
    height: options.height,
    colorMode: options.colorMode ?? "indexed",
    palette: createPalette(options.palette),
    layers: [layer],
    frames: [frame],
    cels: new Map(),
    tags: [],
    slices: [],
    tilesets: [],
    tilemaps: {},
    exportTargets: [],
    nextLayerNumber: 2,
    nextFrameNumber: 2,
    nextTilesetNumber: 1,
  };
  sprite.cels.set(celKey({ layer: layer.id, frame: frame.id }), {
    pixels: blankPixels(sprite.colorMode, options.width * options.height),
  });
  return sprite;
}

export function getCel(sprite: Sprite, target: CelTarget): Cel {
  if (!sprite.layers.some((layer) => layer.id === target.layer)) {
    throw new MotifError(
      "layer_not_found",
      `No layer "${target.layer}". Layers: ${sprite.layers.map((layer) => layer.id).join(", ")}.`,
    );
  }
  if (!sprite.frames.some((frame) => frame.id === target.frame)) {
    throw new MotifError(
      "frame_not_found",
      `No frame "${target.frame}". Frames: ${sprite.frames.map((frame) => frame.id).join(", ")}.`,
    );
  }
  const cel = sprite.cels.get(celKey(target));
  if (
    !cel &&
    sprite.layers.some((layer) => layer.id === target.layer && layer.group)
  ) {
    throw new MotifError(
      "invalid_argument",
      `Layer "${target.layer}" is a group, which holds layers and has no pixels of its own. Draw on a layer inside it.`,
    );
  }
  if (!cel) {
    throw new MotifError(
      "cel_not_found",
      `Layer "${target.layer}" has no cel on frame "${target.frame}".`,
    );
  }
  return cel;
}

/** A blank cel's pixels for this sprite. */
export function blankCelPixels(sprite: Sprite): PixelData {
  return blankPixels(sprite.colorMode, sprite.width * sprite.height);
}

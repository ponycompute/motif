import type { Point, Rect } from "../geometry/rect";
import type { OutlinePlacement } from "../raster/outline";
import type { ColorMode, PixelData } from "../sprite/color-mode";
import type { CanvasAnchor } from "../sprite/resize";
import type {
  BlendMode,
  CelKey,
  CelTarget,
  ExportTarget,
  TagDirection,
} from "../sprite/sprite";
import type { Structure } from "../structure/structure";

/** A rectangle of pixels, row-major: palette indices, or RGBA words in an rgb sprite. */
export interface PixelGrid {
  width: number;
  height: number;
  pixels: PixelData;
}

export interface PixelWrite extends Point {
  color: number;
}

/**
 * Edits to the pixels of one cel. `color` is a palette index in an indexed sprite and an
 * RGBA word (see packRgba) in an rgb or grayscale one; 0 erases to transparent in both. Anything drawn outside the canvas is clipped, not an error. Where a `rect`
 * is optional it defaults to the whole canvas.
 */
export type PixelOp =
  | { type: "set_pixels"; target: CelTarget; pixels: PixelWrite[] }
  | { type: "line"; target: CelTarget; from: Point; to: Point; color: number }
  | {
      type: "rect";
      target: CelTarget;
      rect: Rect;
      color: number;
      filled: boolean;
    }
  | {
      type: "ellipse";
      target: CelTarget;
      rect: Rect;
      color: number;
      filled: boolean;
    }
  | { type: "fill"; target: CelTarget; at: Point; color: number }
  /** Stamps `grid` with its top-left at `at`. Every cell is written, transparent ones too. */
  | { type: "paint_grid"; target: CelTarget; at: Point; grid: PixelGrid }
  /**
   * Moves the region's pixels by (dx, dy). The region is left transparent, and the moved
   * pixels land on top of what was there; transparent pixels in the region do not erase.
   */
  | { type: "shift"; target: CelTarget; rect?: Rect; dx: number; dy: number }
  | {
      type: "flip";
      target: CelTarget;
      rect?: Rect;
      axis: "horizontal" | "vertical";
    }
  /**
   * Turns the region's pixels by `angle` degrees (clockwise) and scales them about the
   * region's centre. The region is left transparent and the result lands on top, clipped
   * to the canvas. `smooth` (default true) keeps diagonal edges clean when turning.
   */
  | {
      type: "rotate";
      target: CelTarget;
      rect?: Rect;
      angle: number;
      scaleX?: number;
      scaleY?: number;
      smooth?: boolean;
    }
  | {
      type: "replace_color";
      target: CelTarget;
      rect?: Rect;
      from: number;
      to: number;
    }
  /**
   * Draws a one-pixel outline around the drawn pixels in the region. "outside" (the default)
   * colours the empty pixels next to them, which can lie just past the region; "inside"
   * colours the shape's own edge. `corners` also counts pixels that only touch diagonally.
   */
  | {
      type: "outline";
      target: CelTarget;
      rect?: Rect;
      color: number;
      placement?: OutlinePlacement;
      corners?: boolean;
    };

/** Palette indices are stable: colours can be changed or appended, never removed. */
export type PaletteOp =
  | { type: "set_palette_color"; index: number; color: string }
  | { type: "add_palette_colors"; colors: string[] }
  /**
   * Replaces every colour after index 0 (always transparent), as when loading a palette
   * file. Pixels keep their indices; a shorter palette is refused while pixels still use
   * an index it would drop.
   */
  | { type: "set_palette"; colors: string[] };

export type StructureOp =
  /**
   * `index` is the position in the stack, 0 being the bottom. Defaults to the top, or with
   * `parent` to the top of that group's contents. `group` makes a group, which holds layers
   * instead of pixels.
   */
  | {
      type: "add_layer";
      name?: string;
      index?: number;
      group?: boolean;
      parent?: string;
      reference?: boolean;
      /** Makes a tilemap layer of this tileset: a grid of its tiles, empty to start. */
      tileset?: string;
    }
  | { type: "remove_layer"; layer: string }
  /**
   * Copies a layer, or a group with everything in it, to right above the original. The copy
   * gets the next id, then the layers in a copied group get the ones after it. Cels linked to
   * each other are linked in the copy too.
   */
  | { type: "duplicate_layer"; layer: string; name?: string }
  /**
   * Draws a layer into the one right below it in the same group, on every frame. The lower
   * layer stays, with its id, name and blend mode; its opacity becomes 1, because both
   * opacities are drawn into the pixels. A tilemap layer becomes an ordinary one. In an
   * indexed sprite mixed colours become the nearest palette colour (see `mergeLayerOps`).
   */
  | { type: "merge_down"; layer: string }
  /**
   * Turns a group into one layer that shows what the group did, with the group's id, name,
   * opacity and blend mode. Hidden and reference layers in it are dropped.
   */
  | { type: "merge_group"; layer: string }
  | {
      type: "update_layer";
      layer: string;
      name?: string;
      visible?: boolean;
      opacity?: number;
      blendMode?: BlendMode;
      reference?: boolean;
    }
  /**
   * Moves a layer, or a group with everything in it, to `index`: its position in the stack
   * once it is taken out, 0 being the bottom. `parent` puts it in that group (null: the top
   * level); left out, it stays in the group it is in.
   */
  | { type: "move_layer"; layer: string; index: number; parent?: string | null }
  /**
   * `index` defaults to the end. With `copyOf`, every layer's cel is copied from that frame;
   * with `linked` too, the new cels are linked to those instead of copied.
   */
  | {
      type: "add_frame";
      index?: number;
      copyOf?: string;
      linked?: boolean;
      durationMs?: number;
    }
  | { type: "remove_frame"; frame: string }
  /**
   * Links one layer's cels on these frames: they all show the first frame's pixels, and
   * drawing on any of them draws on all.
   */
  | { type: "link_cels"; layer: string; frames: string[] }
  /** Gives a linked cel its own copy of its pixels, so it can be drawn on alone. */
  | { type: "unlink_cel"; layer: string; frame: string }
  | { type: "update_frame"; frame: string; durationMs: number }
  /**
   * Moves a frame, with its cels, to `index` in the timeline. Tags stay over the same
   * positions, so a tag covers whichever frames now sit there.
   */
  | { type: "move_frame"; frame: string; index: number }
  /**
   * Names a run of frames, such as "walk". Replaces a tag of the same name; a direction left
   * out keeps that tag's direction, or is forward for a new tag. `rename` gives the tag a
   * new name, which remembered exports of the tag follow.
   */
  | {
      type: "set_tag";
      name: string;
      rename?: string;
      fromFrame: string;
      toFrame: string;
      direction?: TagDirection;
    }
  | { type: "remove_tag"; name: string }
  /**
   * Creates the slice called `name`, or changes it. Fields left out keep their value on an
   * existing slice; `center` or `pivot` set to null removes it. `rename` gives it a new name.
   */
  | {
      type: "set_slice";
      name: string;
      rename?: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      center?: { x: number; y: number; width: number; height: number } | null;
      pivot?: { x: number; y: number } | null;
      color?: string;
    }
  | { type: "remove_slice"; name: string }
  /** Adds an empty tileset ("T1", "T2"…) for tilemap layers to use. */
  | {
      type: "add_tileset";
      name?: string;
      tileWidth: number;
      tileHeight: number;
    }
  | { type: "update_tileset"; tileset: string; name: string }
  /** Removes a tileset no tilemap layer uses. */
  | { type: "remove_tileset"; tileset: string }
  /**
   * Sets one tile's pixels (row-major, tileWidth * tileHeight values in the sprite's colour
   * storage), changing every place it is used. Without `tile` a new tile is appended. Tile
   * 0 is always empty and cannot be set.
   */
  | { type: "set_tile"; tileset: string; tile?: number; pixels: number[] }
  /**
   * Puts tiles in a tilemap cel's grid; tile 0 empties a cell. A tile can be placed
   * flipped: `diagonal` swaps x and y first (square tiles only), so diagonal + flipX is a
   * quarter turn clockwise.
   */
  | {
      type: "set_tiles";
      target: CelTarget;
      cells: {
        column: number;
        row: number;
        tile: number;
        flipX?: boolean;
        flipY?: boolean;
        diagonal?: boolean;
      }[];
    }
  /**
   * Changes the canvas size. Every cel keeps its pixels, with the old canvas placed by
   * `anchor` (centre by default); whatever falls outside the new size is cut off.
   */
  | {
      type: "resize_canvas";
      width: number;
      height: number;
      anchor?: CanvasAnchor;
    }
  /**
   * Converts every cel to another colour mode. To indexed, each colour becomes the nearest
   * palette colour, so add the colours you want kept to the palette first.
   */
  | { type: "set_color_mode"; mode: ColorMode }
  /** Renames the document. */
  | { type: "set_sprite_name"; name: string }
  /** Saves where to export. Replaces a target with the same path. */
  | { type: "set_export_target"; target: ExportTarget }
  | { type: "remove_export_target"; path: string };

export type Op = PixelOp | PaletteOp | StructureOp;

/** What an op changed in one cel: the bounding box and its pixels before and after. */
export interface PixelPatch {
  kind: "pixels";
  celKey: CelKey;
  rect: Rect;
  /** The canvas size the rect refers to; a revert after a resize leaves the pixels alone. */
  canvas?: { width: number; height: number };
  before: PixelData;
  after: PixelData;
}

export interface PalettePatch {
  kind: "palette";
  before: string[];
  after: string[];
}

export interface CelSnapshot {
  key: CelKey;
  pixels: PixelData;
  /** Set when the cel shared its pixels with the cel under this key (a linked cel). */
  linkedTo?: CelKey;
}

/** A change to layers, frames or tags, with the cels it created and destroyed. */
export interface StructurePatch {
  kind: "structure";
  before: Structure;
  after: Structure;
  celsAdded: CelSnapshot[];
  celsRemoved: CelSnapshot[];
}

export type Patch = PixelPatch | PalettePatch | StructurePatch;

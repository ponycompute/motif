import type { Rect } from "../geometry/rect";
import type { Sprite } from "../sprite/sprite";
import { tilesetOfLayer } from "../sprite/tilemap";
import { applyPaletteOp } from "./apply-palette-op";
import { applyPixelOp } from "./apply-pixel-op";
import { applyStructureOp, applyTilemapPixelOp } from "./apply-structure-op";
import type { Op, Patch } from "./op";

export interface ApplyOptions {
  /** Pixel ops change nothing outside this region. Palette and structure ops ignore it. */
  clip?: Rect;
}

/**
 * Applies one op to the sprite in place. Returns the patch that undoes it, or null when
 * the op changed nothing. Arguments are validated before anything is changed, so a
 * throwing op leaves the sprite untouched.
 */
export function applyOp(
  sprite: Sprite,
  op: Op,
  options: ApplyOptions = {},
): Patch | null {
  switch (op.type) {
    case "set_palette_color":
    case "add_palette_colors":
    case "set_palette":
      return applyPaletteOp(sprite, op);
    case "add_layer":
    case "remove_layer":
    case "duplicate_layer":
    case "merge_down":
    case "merge_group":
    case "update_layer":
    case "move_layer":
    case "add_frame":
    case "remove_frame":
    case "link_cels":
    case "unlink_cel":
    case "update_frame":
    case "move_frame":
    case "set_tag":
    case "remove_tag":
    case "set_slice":
    case "remove_slice":
    case "add_tileset":
    case "update_tileset":
    case "remove_tileset":
    case "set_tile":
    case "set_tiles":
    case "set_export_target":
    case "remove_export_target":
    case "resize_canvas":
    case "set_sprite_name":
    case "set_color_mode":
      return applyStructureOp(sprite, op);
    default:
      // Drawing on a tilemap layer draws into its tiles.
      if (tilesetOfLayer(sprite, op.target.layer)) {
        return applyTilemapPixelOp(sprite, op, options.clip);
      }
      return applyPixelOp(sprite, op, options.clip);
  }
}

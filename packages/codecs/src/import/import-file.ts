import { MotifError } from "@motif/core";
import { decodeAseprite } from "../aseprite/decode";
import { decodeGif } from "../gif/decode";
import { decodeAnimatedPng, isAnimatedPng } from "../png/decode";
import { importPng } from "../png/import";
import { decodePxo } from "../pxo/decode";
import { importRestoredSheet } from "../restore/import-restored-sheet";
import type { GridRestoreOptions } from "../restore/restore-grid";
import {
  importSpriteSheet,
  type SheetSlicing,
} from "../spritesheet/import-sheet";
import { importAnimation } from "./import-animation";
import type { ImportResult } from "./types";

/** The file kinds Motif opens, as lower-case extensions. */
export const OPENABLE_EXTENSIONS = [
  ".aseprite",
  ".ase",
  ".pxo",
  ".png",
  ".gif",
];

/**
 * Reads a file into a sprite, picking the importer by the file's extension. `slicing` cuts
 * a PNG into frames as a sprite sheet; without it a PNG is one image, or an animation when it
 * is an animated PNG. A GIF opens as an animation. `restore` brings an image of pixel art drawn
 * larger than its pixels back to one pixel per art pixel; the frames of a sheet or an animation
 * share one grid and palette.
 */
export function importFile(
  path: string,
  bytes: Uint8Array,
  slicing?: SheetSlicing,
  restore?: GridRestoreOptions,
): ImportResult {
  const fileName = path.split(/[\\/]/).pop() ?? path;
  const name = fileName.replace(/\.[^.]+$/, "") || "Imported";
  const options = { id: crypto.randomUUID(), name };
  const extension = fileName.toLowerCase().split(".").pop();
  if (slicing && extension !== "png") {
    throw new MotifError(
      "invalid_argument",
      `Only a PNG can be cut into frames as a sprite sheet; "${fileName}" is not a PNG.`,
    );
  }
  if (restore && extension !== "png" && extension !== "gif") {
    throw new MotifError(
      "invalid_argument",
      `Only a PNG or a GIF can have its pixel grid restored; "${fileName}" is neither.`,
    );
  }
  if (restore && slicing) {
    if ("frameData" in slicing) {
      throw new MotifError(
        "invalid_argument",
        "A sheet whose pixel grid is restored is cut by a frame size, not by frame data: give frameWidth and frameHeight in the image's own pixels.",
      );
    }
    return importRestoredSheet(bytes, slicing, restore, options);
  }
  switch (extension) {
    case "aseprite":
    case "ase":
      return decodeAseprite(bytes, options);
    case "pxo":
      return decodePxo(bytes, options);
    case "png":
      if (slicing) {
        return importSpriteSheet(bytes, slicing, options);
      }
      if (isAnimatedPng(bytes)) {
        return importAnimation(
          decodeAnimatedPng(bytes),
          "animated PNG",
          options,
          restore,
        );
      }
      return importPng(bytes, options, restore);
    case "gif":
      return importAnimation(decodeGif(bytes), "GIF", options, restore);
    default:
      throw new MotifError(
        "invalid_argument",
        `Motif opens .aseprite, .ase, .pxo, .png and .gif files; "${fileName}" is none of those.`,
      );
  }
}

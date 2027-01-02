import {
  type ExportTarget,
  exportFrames,
  isLayerShown,
  type Sprite,
} from "@motif/core";

export type ExportFormat = ExportTarget["format"];

/** What the export dialog's fields hold, for every format at once, so switching loses nothing. */
export interface ExportChoices {
  format: ExportFormat;
  /** With the chosen format's extension; relative to the project. */
  path: string;
  scale: number;
  /** png */
  frame: string;
  /** spritesheet and gif; empty for every frame. */
  tag: string;
  /** spritesheet: everything in one row, `columns` per row, or packed. */
  arrange: "row" | "columns" | "packed";
  columns: number;
  padding: number;
  trim: boolean;
  mergeDuplicates: boolean;
  splitLayers: boolean;
  tileset: string;
}

const EXTENSIONS: Record<ExportFormat, string> = {
  png: ".png",
  spritesheet: ".png",
  gif: ".gif",
  aseprite: ".aseprite",
  tileset: ".png",
};

/** The path with the format's extension, in place of another export extension it may have. */
export function pathForFormat(path: string, format: ExportFormat): string {
  const trimmed = path.trim();
  if (format === "aseprite" && /\.ase$/i.test(trimmed)) {
    return trimmed;
  }
  const extension = EXTENSIONS[format];
  return trimmed.toLowerCase().endsWith(extension)
    ? trimmed
    : `${trimmed.replace(/\.(png|gif|aseprite|ase)$/i, "")}${extension}`;
}

/** The sprite's name as a file name that every system accepts. */
export function fileNameFor(spriteName: string): string {
  const name = spriteName
    .replace(/\.(png|gif|aseprite|ase|pxo)$/i, "")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes.
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .trim()
    .replace(/^\.+|\.+$/g, "");
  return name || "sprite";
}

/**
 * What the dialog opens with: the export this document remembered last, or else an animation
 * as a sheet and a single frame as a PNG, at the top of the project.
 */
export function initialChoices(
  sprite: Sprite,
  activeFrame: string,
): ExportChoices {
  const last = sprite.exportTargets.at(-1);
  const format =
    last?.format ?? (sprite.frames.length > 1 ? "spritesheet" : "png");
  return {
    format,
    path: last?.path ?? pathForFormat(fileNameFor(sprite.name), format),
    scale: last?.scale ?? 1,
    frame:
      last?.format === "png"
        ? (last.frame ?? sprite.frames[0].id)
        : activeFrame,
    tag: last?.tag ?? "",
    arrange:
      last?.layout === "packed" ? "packed" : last?.columns ? "columns" : "row",
    columns:
      last?.columns ?? Math.max(1, Math.ceil(Math.sqrt(sprite.frames.length))),
    padding: last?.padding ?? 0,
    trim: last?.trim ?? false,
    mergeDuplicates: last?.mergeDuplicates ?? false,
    splitLayers: last?.splitLayers ?? false,
    tileset: last?.tileset ?? sprite.tilesets[0]?.id ?? "",
  };
}

/** The export the choices describe, with only the fields its format uses. */
export function targetFor(choices: ExportChoices): ExportTarget {
  const { format, scale } = choices;
  const path = pathForFormat(choices.path, format);
  const tag = choices.tag || undefined;
  switch (format) {
    case "png":
      return { format, path, scale, frame: choices.frame };
    case "gif":
      return { format, path, scale, tag };
    case "aseprite":
      return { format, path };
    case "tileset":
      return { format, path, scale, tileset: choices.tileset };
    case "spritesheet":
      return {
        format,
        path,
        scale,
        tag,
        columns: choices.arrange === "columns" ? choices.columns : undefined,
        layout: choices.arrange === "packed" ? "packed" : undefined,
        padding: choices.padding,
        trim: choices.trim,
        mergeDuplicates: choices.mergeDuplicates,
        splitLayers: choices.splitLayers,
      };
  }
}

/** More than this takes gigabytes of memory to write, so the dialog refuses it. */
export const MAX_EXPORT_PIXELS = 128 * 1024 * 1024;
/** Up to this, the preview is the export itself; past it, the export at a smaller scale. */
const MAX_PREVIEW_PIXELS = 4 * 1024 * 1024;

/** How many pixels an export draws over all its frames, before trimming or merging. */
export function exportPixels(sprite: Sprite, target: ExportTarget): number {
  const scale = target.scale ?? 1;
  const canvas = sprite.width * sprite.height * scale * scale;
  switch (target.format) {
    case "aseprite":
      return 0;
    case "tileset": {
      const tileset =
        sprite.tilesets.find((each) => each.id === target.tileset) ??
        sprite.tilesets[0];
      return tileset
        ? tileset.tiles.length *
            tileset.tileWidth *
            tileset.tileHeight *
            scale *
            scale
        : 0;
    }
    default: {
      const layers = target.splitLayers
        ? sprite.layers.filter(
            (layer, index) =>
              !layer.group &&
              !layer.reference &&
              isLayerShown(sprite.layers, index),
          ).length
        : 1;
      return canvas * exportFrames(sprite, target).length * layers;
    }
  }
}

/** The scale to preview an export at: its own when that is quick to draw, or a smaller one. */
export function previewScale(sprite: Sprite, target: ExportTarget): number {
  const scale = target.scale ?? 1;
  const unscaled = exportPixels(sprite, { ...target, scale: 1 });
  const fitting = Math.floor(
    Math.sqrt(MAX_PREVIEW_PIXELS / Math.max(1, unscaled)),
  );
  return Math.max(1, Math.min(scale, fitting));
}

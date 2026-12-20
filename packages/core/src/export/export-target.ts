import { MotifError } from "../errors";
import { type ExportTarget, playOrder, type Sprite } from "../sprite/sprite";

export const MAX_EXPORT_SCALE = 64;

const EXTENSIONS: Record<ExportTarget["format"], string[]> = {
  png: [".png"],
  spritesheet: [".png"],
  gif: [".gif"],
  aseprite: [".aseprite", ".ase"],
  tileset: [".png"],
};

function fail(message: string): never {
  throw new MotifError("invalid_argument", message);
}

function requireWholeNumber(
  name: string,
  value: number | undefined,
  min: number,
  max: number,
): void {
  if (
    value !== undefined &&
    (!Number.isInteger(value) || value < min || value > max)
  ) {
    fail(`${name} must be a whole number from ${min} to ${max}; got ${value}.`);
  }
}

/**
 * Checks a target against the sprite and returns it with only the fields its format uses.
 * The path stays relative: the host decides where the project root is and keeps writes inside it.
 */
export function validateExportTarget(
  sprite: Sprite,
  target: ExportTarget,
): ExportTarget {
  const path = target.path.trim().replaceAll("\\", "/");
  const extensions = EXTENSIONS[target.format];
  if (!extensions.some((extension) => path.toLowerCase().endsWith(extension))) {
    fail(
      `${target.format === "aseprite" ? "An" : "A"} ${target.format} export needs a path ending in ${extensions.join(" or ")}; got "${target.path}".`,
    );
  }
  if (
    path.startsWith("/") ||
    /^[a-z]:/i.test(path) ||
    path.split("/").includes("..")
  ) {
    fail(
      `"${target.path}" must be a path inside the project, relative to its root, such as "assets/hero.png".`,
    );
  }
  // An Aseprite file is the whole sprite at its own size, so no other field applies to it.
  if (target.format === "aseprite") {
    return { format: target.format, path };
  }
  requireWholeNumber("scale", target.scale, 1, MAX_EXPORT_SCALE);
  requireWholeNumber("columns", target.columns, 1, 1024);
  requireWholeNumber("padding", target.padding, 0, 64);
  if (
    target.layout !== undefined &&
    target.layout !== "rows" &&
    target.layout !== "packed"
  ) {
    fail(`layout must be "rows" or "packed"; got "${String(target.layout)}".`);
  }
  if (
    target.format !== "png" &&
    target.tag !== undefined &&
    !sprite.tags.some((tag) => tag.name === target.tag)
  ) {
    fail(
      `No tag "${target.tag}". Tags: ${sprite.tags.map((tag) => tag.name).join(", ") || "none"}.`,
    );
  }
  if (
    target.format === "png" &&
    target.frame !== undefined &&
    !sprite.frames.some((frame) => frame.id === target.frame)
  ) {
    fail(
      `No frame "${target.frame}". Frames: ${sprite.frames.map((frame) => frame.id).join(", ")}.`,
    );
  }
  const result: ExportTarget = { format: target.format, path };
  if (target.scale !== undefined && target.scale !== 1) {
    result.scale = target.scale;
  }
  if (target.format === "png" && target.frame !== undefined) {
    result.frame = target.frame;
  }
  if (target.format !== "png" && target.tag !== undefined) {
    result.tag = target.tag;
  }
  if (target.format === "tileset") {
    const tileset =
      target.tileset === undefined
        ? sprite.tilesets[0]
        : sprite.tilesets.find((candidate) => candidate.id === target.tileset);
    if (!tileset) {
      fail(
        target.tileset === undefined
          ? "This sprite has no tilesets to export. Make one with edit_tilesets."
          : `No tileset "${target.tileset}". Tilesets: ${sprite.tilesets.map((candidate) => candidate.id).join(", ") || "none"}.`,
      );
    }
    if (target.tileset !== undefined) {
      result.tileset = target.tileset;
    }
    if (target.columns !== undefined) {
      result.columns = target.columns;
    }
    delete result.tag;
  }
  if (target.format === "spritesheet") {
    if (target.columns !== undefined && target.layout !== "packed") {
      result.columns = target.columns;
    }
    if (target.trim) {
      result.trim = true;
    }
    if (target.padding) {
      result.padding = target.padding;
    }
    if (target.layout === "packed") {
      result.layout = "packed";
    }
    if (target.mergeDuplicates) {
      result.mergeDuplicates = true;
    }
    if (target.splitLayers) {
      result.splitLayers = true;
    }
  }
  return result;
}

/**
 * The frames a target covers: in timeline order, except that a GIF of a tag plays it in the
 * tag's direction.
 */
export function exportFrames(sprite: Sprite, target: ExportTarget): string[] {
  if (target.format === "png") {
    return [target.frame ?? sprite.frames[0].id];
  }
  if (target.format === "aseprite" || target.tag === undefined) {
    return sprite.frames.map((frame) => frame.id);
  }
  const tag = sprite.tags.find((candidate) => candidate.name === target.tag);
  if (!tag) {
    fail(
      `No tag "${target.tag}". Tags: ${sprite.tags.map((candidate) => candidate.name).join(", ") || "none"}.`,
    );
  }
  const from = sprite.frames.findIndex((frame) => frame.id === tag.fromFrame);
  const to = sprite.frames.findIndex((frame) => frame.id === tag.toFrame);
  if (target.format === "gif") {
    return playOrder(from, to, tag.direction).map(
      (index) => sprite.frames[index].id,
    );
  }
  return sprite.frames.slice(from, to + 1).map((frame) => frame.id);
}

export function describeExportTarget(target: ExportTarget): string {
  const details = [
    target.frame && `frame ${target.frame}`,
    target.tag && `tag "${target.tag}"`,
    target.scale && target.scale !== 1 && `${target.scale}x`,
    target.columns && `${target.columns} per row`,
    target.layout === "packed" && "packed",
    target.trim && "trimmed",
    target.padding && `${target.padding}px padding`,
    target.mergeDuplicates && "duplicates merged",
    target.splitLayers && "one cell per layer",
    target.tileset && `tileset ${target.tileset}`,
  ].filter(Boolean);
  return `${target.format} → ${target.path}${details.length > 0 ? ` (${details.join(", ")})` : ""}`;
}

import {
  type ExportTarget,
  exportFrames,
  flattenFrame,
  type Sprite,
  validateExportTarget,
} from "@motif/core";
import {
  encodeAseprite,
  formerBackgrounds,
  groupsChangedByAseprite,
} from "../aseprite/encode";
import { encodeGif } from "../gif/encode";
import { encodePng } from "../png/encode";
import { buildSpriteSheet, scaleNearest } from "../spritesheet/sprite-sheet";
import { buildTilesetSheet } from "../spritesheet/tileset-sheet";

export interface ExportFile {
  /** Relative to the project root. */
  path: string;
  bytes: Uint8Array;
}

export interface RenderedExport {
  target: ExportTarget;
  files: ExportFile[];
  /** One line saying what was produced, for agents and the terminal. */
  summary: string;
}

/**
 * Turns an export target into file contents. Writing them is left to the caller, which is
 * the one that knows where the project is on disk.
 */
export function renderExport(
  sprite: Sprite,
  requested: ExportTarget,
): RenderedExport {
  const target = validateExportTarget(sprite, requested);
  const scale = target.scale ?? 1;
  const width = sprite.width * scale;
  const height = sprite.height * scale;
  const frameImage = (frame: string): Uint8ClampedArray =>
    scaleNearest(
      flattenFrame(sprite, frame),
      sprite.width,
      sprite.height,
      scale,
    );

  switch (target.format) {
    case "png": {
      const [frame] = exportFrames(sprite, target);
      return {
        target,
        files: [
          {
            path: target.path,
            bytes: encodePng(frameImage(frame), width, height),
          },
        ],
        summary: `frame ${frame} as a ${width}x${height} PNG`,
      };
    }
    case "spritesheet": {
      const sheet = buildSpriteSheet(sprite, {
        scale,
        tag: target.tag,
        columns: target.columns,
        trim: target.trim,
        padding: target.padding,
        layout: target.layout,
        mergeDuplicates: target.mergeDuplicates,
        splitLayers: target.splitLayers,
        imageName: target.path.split("/").pop() ?? target.path,
      });
      return {
        target,
        files: [
          {
            path: target.path,
            bytes: encodePng(sheet.rgba, sheet.width, sheet.height),
          },
          {
            path: `${target.path.slice(0, -4)}.json`,
            bytes: new TextEncoder().encode(
              `${JSON.stringify(sheet.metadata, null, 2)}\n`,
            ),
          },
        ],
        summary: `${sheet.metadata.frames.length} ${target.splitLayers ? "layer cells" : "frames"} as a ${sheet.width}x${sheet.height} sprite sheet with frame data`,
      };
    }
    case "tileset": {
      const tileset =
        sprite.tilesets.find((candidate) => candidate.id === target.tileset) ??
        sprite.tilesets[0];
      const sheet = buildTilesetSheet(sprite, tileset, {
        columns: target.columns,
        scale,
        imageName: target.path.split("/").pop() ?? target.path,
      });
      const { tileCount } = sheet.metadata.tileset;
      return {
        target,
        files: [
          {
            path: target.path,
            bytes: encodePng(sheet.rgba, sheet.width, sheet.height),
          },
          {
            path: `${target.path.slice(0, -4)}.json`,
            bytes: new TextEncoder().encode(
              `${JSON.stringify(sheet.metadata, null, 2)}\n`,
            ),
          },
        ],
        summary: `${tileCount} tile${tileCount === 1 ? "" : "s"} of tileset ${tileset.id} as a ${sheet.width}x${sheet.height} PNG, with ${sheet.metadata.tilemaps.length} tilemap grid${sheet.metadata.tilemaps.length === 1 ? "" : "s"} in the JSON`,
      };
    }
    case "aseprite": {
      const count = (many: number, one: string) =>
        `${many} ${one}${many === 1 ? "" : "s"}`;
      const changed = groupsChangedByAseprite(sprite)
        .map((name) => `"${name}"`)
        .join(", ");
      const backgrounds = formerBackgrounds(sprite)
        .map((name) => `"${name}"`)
        .join(", ");
      return {
        target,
        files: [{ path: target.path, bytes: encodeAseprite(sprite) }],
        summary: `the whole sprite as a ${sprite.width}x${sprite.height} Aseprite file with ${count(sprite.layers.length, "layer")}, ${count(sprite.frames.length, "frame")} and ${count(sprite.tags.length, "tag")}${changed ? `. In Aseprite, blend modes inside ${changed} will not reach the layers below that group: once any group has its own opacity or blend mode, Aseprite composites every group separately` : ""}${backgrounds ? `. ${backgrounds} is written as a normal layer, because a background has to be the bottom layer and opaque all over` : ""}`,
      };
    }
    case "gif": {
      const frames = exportFrames(sprite, target);
      const durations = new Map(
        sprite.frames.map((frame) => [frame.id, frame.durationMs]),
      );
      const bytes = encodeGif(
        frames.map((frame) => ({
          rgba: frameImage(frame),
          durationMs: durations.get(frame) ?? 100,
        })),
        width,
        height,
      );
      const total = frames.reduce(
        (sum, frame) => sum + (durations.get(frame) ?? 0),
        0,
      );
      return {
        target,
        files: [{ path: target.path, bytes }],
        summary: `${frames.length} frames as a looping ${width}x${height} GIF, ${total} ms per loop`,
      };
    }
  }
}

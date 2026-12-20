import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  buildSpriteSheet,
  encodeAseprite,
  encodeGif,
  encodePng,
  type GridRestoreOptions,
  importFile,
  type RestoredSheetSlicing,
} from "@motif/codecs";
import { flattenFrame, serializeSprite } from "@motif/core";
import type { ProjectFiles } from "./project-files";

/** Below this, `motif restore` still writes the art but exits with LOW_CONFIDENCE_EXIT. */
export const LOW_CONFIDENCE = 0.4;
/** Exit code for a restore that worked but whose grid was faint, so scripts can flag it. */
export const LOW_CONFIDENCE_EXIT = 3;

export interface RestoreRequest {
  /** The PNG or GIF to restore, absolute or relative to `workingDirectory`. */
  input: string;
  /** .png, .gif, .aseprite or .ase to write; without it, a new tab in the project. */
  output?: string;
  options: GridRestoreOptions;
  /**
   * For an animation laid out as a sheet: one frame's size in the image's own pixels. Every
   * frame then shares one grid and palette, and a .png output is a sheet in the same layout.
   */
  sheet?: RestoredSheetSlicing;
}

export interface RestoreReport {
  input: string;
  /** Where the art went: a file, or "document" for a new tab in the project. */
  output: string;
  sourceWidth: number;
  sourceHeight: number;
  /** One frame's size, in art pixels. */
  width: number;
  height: number;
  frames: number;
  pixelSize: number;
  confidence: number;
  colors: number;
  /** The background made transparent, when one was: #rrggbb, or "checkerboard". */
  background?: string;
  warnings: string[];
}

export interface RestoreOutcome {
  report: RestoreReport;
  exitCode: number;
}

/**
 * Restores the pixel grid of a PNG or GIF (each of its frames, for a GIF or animated PNG) and writes the art at one pixel per art pixel, with no
 * editor or daemon. `daemonRunning` guards the project's documents: a running daemon owns them
 * and would overwrite a change made behind its back.
 */
export async function restoreImage(
  request: RestoreRequest,
  context: {
    workingDirectory: string;
    files: ProjectFiles;
    daemonRunning: boolean;
  },
): Promise<RestoreOutcome> {
  const inputPath = path.resolve(context.workingDirectory, request.input);
  if (![".png", ".gif"].includes(path.extname(inputPath).toLowerCase())) {
    throw new Error(
      `motif restore reads a .png or .gif; "${request.input}" is neither.`,
    );
  }
  const outputPath =
    request.output === undefined
      ? undefined
      : path.resolve(context.workingDirectory, request.output);
  const outputKind = outputPath
    ? path.extname(outputPath).toLowerCase()
    : "document";
  if (![".png", ".gif", ".aseprite", ".ase", "document"].includes(outputKind)) {
    throw new Error(
      `motif restore writes a .png, .gif, .aseprite or .ase file; "${request.output}" is none of those.`,
    );
  }
  if (!outputPath && context.daemonRunning) {
    throw new Error(
      "Motif is running for this project, so the restored art cannot be added to it from here. Give an output file (such as art.png), ask your agent to open the image with restoreGrid, or run `motif stop` first.",
    );
  }

  const bytes = new Uint8Array(await readFile(inputPath));
  const { sprite, warnings, restored } = importFile(
    inputPath,
    bytes,
    request.sheet,
    request.options,
  );
  if (!restored) {
    throw new Error("The image was opened without restoring its grid.");
  }

  if (!outputPath) {
    await context.files.addDocument(serializeSprite(sprite));
  } else if (outputKind === ".gif") {
    const frames = sprite.frames.map((frame) => ({
      rgba: new Uint8ClampedArray(flattenFrame(sprite, frame.id)),
      durationMs: frame.durationMs,
    }));
    await writeFile(outputPath, encodeGif(frames, sprite.width, sprite.height));
  } else if (outputKind === ".png" && sprite.frames.length > 1) {
    const columns = request.sheet
      ? Math.max(1, Math.floor(restored.sourceWidth / request.sheet.frameWidth))
      : sprite.frames.length;
    const sheet = buildSpriteSheet(sprite, {
      imageName: path.basename(outputPath),
      columns: Math.min(columns, sprite.frames.length),
    });
    await writeFile(
      outputPath,
      encodePng(sheet.rgba, sheet.width, sheet.height),
    );
  } else if (outputKind === ".png") {
    const rgba = flattenFrame(sprite, sprite.frames[0].id);
    await writeFile(outputPath, encodePng(rgba, sprite.width, sprite.height));
  } else {
    await writeFile(outputPath, encodeAseprite(sprite));
  }

  const report: RestoreReport = {
    input: request.input,
    output: request.output ?? "document",
    sourceWidth: restored.sourceWidth,
    sourceHeight: restored.sourceHeight,
    width: sprite.width,
    height: sprite.height,
    frames: sprite.frames.length,
    pixelSize: restored.pixelSize,
    confidence: restored.confidence,
    colors: sprite.palette.colors.length - 1,
    ...(restored.background ? { background: restored.background } : {}),
    warnings,
  };
  return {
    report,
    exitCode: restored.confidence < LOW_CONFIDENCE ? LOW_CONFIDENCE_EXIT : 0,
  };
}

/** The report in a sentence or two, for the terminal. */
export function describeRestore(report: RestoreReport): string[] {
  const where =
    report.output === "document"
      ? "a new tab in the project"
      : `${report.output}`;
  const lines = [
    `Restored ${report.input}: ${report.sourceWidth}x${report.sourceHeight} screen pixels became ${report.frames > 1 ? `${report.frames} frames of ` : ""}${report.width}x${report.height} art pixels, ${report.pixelSize.toFixed(1)} screen pixels each (confidence ${report.confidence.toFixed(2)}), ${report.colors} colours.${report.background === "checkerboard" ? " Made the painted checkerboard background transparent." : report.background ? ` Made the background (${report.background}) transparent.` : ""} Wrote ${where}.`,
  ];
  for (const warning of report.warnings) {
    lines.push(`Note: ${warning}`);
  }
  return lines;
}

/** Reads "64x48" into a width and height. */
export function parseSize(
  value: string,
  option = "--size",
): { width: number; height: number } {
  const match = /^(\d+)x(\d+)$/i.exec(value.trim());
  if (!match) {
    throw new Error(
      `${option} takes a width and height such as 64x64; got "${value}".`,
    );
  }
  return { width: Number(match[1]), height: Number(match[2]) };
}

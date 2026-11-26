import { renderExport } from "@motif/codecs";
import {
  deserializeSprite,
  type ExportTarget,
  MotifError,
  type Sprite,
} from "@motif/core";
import type { ProjectFileAccess } from "@motif/mcp";
import type { ProjectFiles } from "./project-files";

/**
 * Writes the document's remembered exports, without a daemon or editor, so a build script
 * or CI job can regenerate game assets. Returns one line per export written.
 */
export async function runExports(
  project: ProjectFiles,
  files: ProjectFileAccess,
  onlyPaths: string[],
): Promise<string[]> {
  const saved = await project.loadDocument();
  if (!saved) {
    throw new MotifError(
      "invalid_argument",
      `There is no Motif document in ${project.directory}. Run \`motif serve\` or connect an agent first.`,
    );
  }
  const sprite = deserializeSprite(saved);
  const targets =
    onlyPaths.length === 0
      ? sprite.exportTargets
      : onlyPaths.map((wanted) => {
          const target = sprite.exportTargets.find(
            (candidate) => candidate.path === wanted,
          );
          if (!target) {
            throw new MotifError(
              "invalid_argument",
              `No remembered export at "${wanted}". Remembered: ${sprite.exportTargets.map((candidate) => candidate.path).join(", ") || "none"}.`,
            );
          }
          return target;
        });
  return writeExports(sprite, targets, files);
}

/** Renders and writes the given exports of a sprite. Returns one line per export written. */
export async function writeExports(
  sprite: Sprite,
  targets: readonly ExportTarget[],
  files: ProjectFileAccess,
): Promise<string[]> {
  if (targets.length === 0) {
    throw new MotifError(
      "invalid_argument",
      "This document remembers no exports. Ask your agent to export with remember: true, then run this again.",
    );
  }
  const lines: string[] = [];
  for (const target of targets) {
    const rendered = renderExport(sprite, target);
    const written: string[] = [];
    for (const file of rendered.files) {
      written.push(await files.write(file.path, file.bytes));
    }
    lines.push(`${rendered.summary}: ${written.join(", ")}`);
  }
  return lines;
}

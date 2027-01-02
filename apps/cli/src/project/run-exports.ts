import { renderExport } from "@motif/codecs";
import {
  deserializeSprite,
  type ExportTarget,
  MotifError,
  type Sprite,
} from "@motif/core";
import type { ProjectFileAccess } from "@motif/mcp";
import type { ExportOutcome } from "@motif/session";
import type { ProjectDirectoryAccess } from "./project-file-access";
import type { ProjectFiles } from "./project-files";

/**
 * Writes the remembered exports of every document in the project, without a daemon or
 * editor, so a build script or CI job can regenerate game assets. Returns one line per
 * export written.
 */
export async function runExports(
  project: ProjectFiles,
  files: ProjectFileAccess,
  onlyPaths: string[],
): Promise<string[]> {
  const { documents } = await project.loadWorkspace();
  if (documents.length === 0) {
    throw new MotifError(
      "invalid_argument",
      `There is no Motif document in ${project.directory}. Run \`motif serve\` or connect an agent first.`,
    );
  }
  const sprites = documents.map(({ document }) => deserializeSprite(document));
  const remembered = sprites.flatMap((sprite) =>
    sprite.exportTargets.map((target) => ({ sprite, target })),
  );
  const wanted =
    onlyPaths.length === 0
      ? remembered
      : onlyPaths.map((path) => {
          const found = remembered.find(({ target }) => target.path === path);
          if (!found) {
            throw new MotifError(
              "invalid_argument",
              `No remembered export at "${path}". Remembered: ${remembered.map(({ target }) => target.path).join(", ") || "none"}.`,
            );
          }
          return found;
        });
  if (wanted.length === 0) {
    throw new MotifError(
      "invalid_argument",
      "No document remembers an export. Export from the editor and remember it, or ask your agent to export with remember: true, then run this again.",
    );
  }
  const lines: string[] = [];
  for (const sprite of sprites) {
    const targets = wanted
      .filter((entry) => entry.sprite === sprite)
      .map((entry) => entry.target);
    if (targets.length > 0) {
      lines.push(...(await writeExports(sprite, targets, files)));
    }
  }
  return lines;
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
      "This document remembers no exports. Export from the editor and remember it, or ask your agent to export with remember: true, then run this again.",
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

/**
 * Writes one export the user set up in the editor. Files already there are reported instead
 * of replaced, unless the user said to or the document already exports the same there.
 */
export async function writeExport(
  sprite: Sprite,
  target: ExportTarget,
  files: ProjectDirectoryAccess,
  replace: boolean,
): Promise<ExportOutcome> {
  const rendered = renderExport(sprite, target);
  const paths = rendered.files.map((file) => file.path);
  const isRemembered = sprite.exportTargets.some(
    (each) =>
      each.path === rendered.target.path &&
      each.format === rendered.target.format,
  );
  if (!replace && !isRemembered) {
    const existing: string[] = [];
    for (const path of paths) {
      if (await files.exists(path)) {
        existing.push(path);
      }
    }
    if (existing.length > 0) {
      return { status: "exists", paths: existing };
    }
  }
  for (const file of rendered.files) {
    await files.write(file.path, file.bytes);
  }
  return { status: "written", paths };
}

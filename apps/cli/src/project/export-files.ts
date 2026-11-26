import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { MotifError } from "@motif/core";
import type { ExportFiles } from "@motif/mcp";

/** Lets agents export into the project directory, and nowhere outside it. */
export function createExportFiles(projectDirectory: string): ExportFiles {
  const root = path.resolve(projectDirectory);
  return {
    async write(relativePath, bytes) {
      const resolved = path.resolve(root, relativePath);
      if (
        path.isAbsolute(relativePath) ||
        !resolved.startsWith(root + path.sep)
      ) {
        throw new MotifError(
          "invalid_argument",
          `"${relativePath}" is outside the project. Use a path relative to ${root}.`,
        );
      }
      await mkdir(path.dirname(resolved), { recursive: true });
      await writeFile(resolved, bytes);
      return resolved;
    },
  };
}

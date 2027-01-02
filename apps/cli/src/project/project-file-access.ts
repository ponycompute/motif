import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { MotifError } from "@motif/core";
import type { ProjectFileAccess } from "@motif/mcp";

export interface ProjectDirectoryAccess extends ProjectFileAccess {
  /** Whether something is already at a path relative to the project. */
  exists(relativePath: string): Promise<boolean>;
}

/** Lets agents read and write files in the project directory, and nowhere outside it. */
export function createProjectFileAccess(
  projectDirectory: string,
): ProjectDirectoryAccess {
  const root = path.resolve(projectDirectory);
  const resolve = (relativePath: string): string => {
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
    return resolved;
  };
  return {
    async write(relativePath, bytes) {
      const resolved = resolve(relativePath);
      await mkdir(path.dirname(resolved), { recursive: true });
      await writeFile(resolved, bytes);
      return resolved;
    },
    async exists(relativePath) {
      try {
        await stat(resolve(relativePath));
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          return false;
        }
        throw error;
      }
    },
    async read(relativePath) {
      const resolved = resolve(relativePath);
      try {
        return new Uint8Array(await readFile(resolved));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          throw new MotifError(
            "invalid_argument",
            `There is no file at ${resolved}.`,
          );
        }
        throw error;
      }
    },
  };
}

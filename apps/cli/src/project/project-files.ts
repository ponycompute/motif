import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { SpriteJson } from "@motif/core";

/** What a running daemon records so that `motif mcp` and `motif stop` can find it. */
export interface DaemonInfo {
  pid: number;
  port: number;
  /** Required on the WebSocket and MCP endpoints; never leaves this machine. */
  token: string;
}

export interface ProjectFiles {
  readonly directory: string;
  readDaemon(): Promise<DaemonInfo | null>;
  writeDaemon(info: DaemonInfo): Promise<void>;
  loadDocument(): Promise<SpriteJson | null>;
  saveDocument(document: SpriteJson): Promise<void>;
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

/** Motif keeps a project's state in `<project>/.motif/`. */
export function createProjectFiles(projectDirectory: string): ProjectFiles {
  const directory = path.join(projectDirectory, ".motif");
  const daemonFile = path.join(directory, "daemon.json");
  const documentFile = path.join(directory, "document.json");

  const prepare = async (): Promise<void> => {
    await mkdir(directory, { recursive: true });
    // daemon.json holds a local access token, so it must never be committed.
    await writeFile(path.join(directory, ".gitignore"), "daemon.json\n*.tmp\n");
  };

  return {
    directory,
    readDaemon: () => readJson<DaemonInfo>(daemonFile),
    async writeDaemon(info) {
      await prepare();
      await writeFile(daemonFile, `${JSON.stringify(info, null, 2)}\n`, {
        mode: 0o600,
      });
    },
    loadDocument: () => readJson<SpriteJson>(documentFile),
    async saveDocument(document) {
      await prepare();
      // Written to a temporary file first so a crash cannot leave half a document.
      const temporary = `${documentFile}.tmp`;
      await writeFile(temporary, JSON.stringify(document));
      await rename(temporary, documentFile);
    },
  };
}

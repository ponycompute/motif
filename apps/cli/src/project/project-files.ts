import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import type { Sprite, SpriteJson } from "@motif/core";
import { encodeDocument } from "./encode-document";

/** What a running daemon records so that `motif mcp` and `motif stop` can find it. */
export interface DaemonInfo {
  pid: number;
  port: number;
  /** Required on the WebSocket and MCP endpoints; never leaves this machine. */
  token: string;
}

/** The project's open documents, in tab order, and the one in front. */
export interface SavedWorkspace {
  documents: { id: string; document: SpriteJson }[];
  /** Null when nothing was saved yet. */
  active: string | null;
}

export interface ProjectFiles {
  readonly directory: string;
  readDaemon(): Promise<DaemonInfo | null>;
  writeDaemon(info: DaemonInfo): Promise<void>;
  loadWorkspace(): Promise<SavedWorkspace>;
  saveDocument(id: string, sprite: Sprite): Promise<void>;
  deleteDocument(id: string): Promise<void>;
  saveTabs(order: string[], active: string): Promise<void>;
  /** Adds a document as a new tab in front, for when no daemon holds the project. Returns its id. */
  addDocument(document: SpriteJson): Promise<string>;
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

/** Tab ids are "D" and a number; nothing else is read as a document file. */
const DOCUMENT_ID = /^D[0-9]+$/;

/**
 * Motif keeps a project's state in `<project>/.motif/`: one file per open document in
 * `documents/`, and their order in `tabs.json`. A project from before tabs has a single
 * `document.json`, which becomes the first tab.
 */
export function createProjectFiles(projectDirectory: string): ProjectFiles {
  const directory = path.join(projectDirectory, ".motif");
  const daemonFile = path.join(directory, "daemon.json");
  const legacyDocumentFile = path.join(directory, "document.json");
  const documentsDirectory = path.join(directory, "documents");
  const tabsFile = path.join(directory, "tabs.json");
  const documentFile = (id: string): string => {
    if (!DOCUMENT_ID.test(id)) {
      throw new Error(`"${id}" is not a document id.`);
    }
    return path.join(documentsDirectory, `${id}.json`);
  };

  const prepare = async (): Promise<void> => {
    await mkdir(documentsDirectory, { recursive: true });
    // daemon.json holds a local access token, so it must never be committed.
    await writeFile(path.join(directory, ".gitignore"), "daemon.json\n*.tmp\n");
  };
  // Written to a temporary file first so a crash cannot leave half a file.
  const writeAtomically = async (
    file: string,
    text: string | Iterable<Uint8Array>,
  ): Promise<void> => {
    await prepare();
    const temporary = `${file}.tmp`;
    await writeFile(temporary, text);
    await rename(temporary, file);
  };
  const saveTabs = (order: string[], active: string): Promise<void> =>
    writeAtomically(
      tabsFile,
      `${JSON.stringify({ order, active }, null, 2)}\n`,
    );

  const loadWorkspace = async (): Promise<SavedWorkspace> => {
    const tabs =
      (await readJson<{ order?: string[]; active?: string }>(tabsFile)) ?? {};
    let names: string[] = [];
    try {
      names = await readdir(documentsDirectory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
    const onDisk = names
      .filter((name) => name.endsWith(".json"))
      .map((name) => name.slice(0, -".json".length))
      .filter((id) => DOCUMENT_ID.test(id));
    // The first tab of a project from before tabs may not have been written yet.
    const legacy = onDisk.includes("D1")
      ? null
      : await readJson<SpriteJson>(legacyDocumentFile);
    if (legacy) {
      onDisk.push("D1");
    }
    if (onDisk.length === 0) {
      return { documents: [], active: null };
    }
    // Tabs in their saved order; a file the order does not mention goes at the end.
    const order = [
      ...(tabs.order ?? []).filter((id) => onDisk.includes(id)),
      ...onDisk
        .filter((id) => !(tabs.order ?? []).includes(id))
        .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))),
    ];
    const documents: SavedWorkspace["documents"] = [];
    for (const id of order) {
      const document =
        id === "D1" && legacy
          ? legacy
          : await readJson<SpriteJson>(documentFile(id));
      if (document) {
        documents.push({ id, document });
      }
    }
    return { documents, active: tabs.active ?? documents[0]?.id ?? null };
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
    loadWorkspace,
    async saveDocument(id, sprite) {
      await writeAtomically(documentFile(id), encodeDocument(sprite));
    },
    async deleteDocument(id) {
      await rm(documentFile(id), { force: true });
    },
    saveTabs,
    async addDocument(document) {
      const saved = await loadWorkspace();
      const ids = saved.documents.map((entry) => entry.id);
      const next = Math.max(0, ...ids.map((id) => Number(id.slice(1)))) + 1;
      const id = `D${next}`;
      // A project from before tabs keeps its drawing as the first tab.
      for (const entry of saved.documents) {
        await writeAtomically(
          documentFile(entry.id),
          JSON.stringify(entry.document),
        );
      }
      await writeAtomically(documentFile(id), JSON.stringify(document));
      await saveTabs([...ids, id], id);
      return id;
    },
  };
}

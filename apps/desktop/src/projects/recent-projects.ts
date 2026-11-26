import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const MAX_RECENT = 10;

export interface RecentProjects {
  /** Most recent first. */
  list(): Promise<string[]>;
  add(projectDirectory: string): Promise<string[]>;
  remove(projectDirectory: string): Promise<string[]>;
  clear(): Promise<string[]>;
  /** The most recent project whose folder still exists, if any. */
  mostRecentExisting(): Promise<string | null>;
}

async function isDirectory(directory: string): Promise<boolean> {
  try {
    return (await stat(directory)).isDirectory();
  } catch {
    return false;
  }
}

/** The recently opened project folders, kept in a small JSON file. */
export function createRecentProjects(file: string): RecentProjects {
  const read = async (): Promise<string[]> => {
    try {
      const { projects } = JSON.parse(await readFile(file, "utf8")) as {
        projects?: unknown;
      };
      return Array.isArray(projects)
        ? projects.filter((entry): entry is string => typeof entry === "string")
        : [];
    } catch {
      // A missing or damaged list only costs the user their recent projects, so start afresh.
      return [];
    }
  };

  const save = async (projects: string[]): Promise<void> => {
    await mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.tmp`;
    await writeFile(temporary, `${JSON.stringify({ projects }, null, 2)}\n`);
    await rename(temporary, file);
  };

  // Updates run one at a time so two quick opens cannot drop each other's entry.
  let queue: Promise<unknown> = Promise.resolve();
  const update = (
    change: (projects: string[]) => string[],
  ): Promise<string[]> => {
    const next = queue.then(async () => {
      const projects = change(await read()).slice(0, MAX_RECENT);
      await save(projects);
      return projects;
    });
    queue = next.catch(() => {});
    return next;
  };

  return {
    list: read,
    add: (projectDirectory) => {
      const entry = path.resolve(projectDirectory);
      return update((projects) => [
        entry,
        ...projects.filter((project) => project !== entry),
      ]);
    },
    remove: (projectDirectory) => {
      const entry = path.resolve(projectDirectory);
      return update((projects) =>
        projects.filter((project) => project !== entry),
      );
    },
    clear: () => update(() => []),
    async mostRecentExisting() {
      for (const project of await read()) {
        if (await isDirectory(project)) {
          return project;
        }
      }
      return null;
    },
  };
}

/** A folder path for menus and dialogs, with the home directory shortened to ~. */
export function displayPath(directory: string, home: string): string {
  return directory === home || directory.startsWith(`${home}${path.sep}`)
    ? `~${directory.slice(home.length)}`
    : directory;
}

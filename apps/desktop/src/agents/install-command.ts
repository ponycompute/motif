import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, lstat, readlink, rm, symlink } from "node:fs/promises";
import path from "node:path";

/** Where the app keeps its `motif` command, inside the bundle's Resources folder. */
export const bundledCommand = (resourcesPath: string): string =>
  path.join(resourcesPath, "bin", "motif");

/** On every macOS shell's PATH, but writable only by an administrator. */
const SYSTEM_DIRECTORY = "/usr/local/bin";

/** Folders for a user's own commands, best first. One is used only when it is on their PATH. */
const commandDirectories = (homeDirectory: string): string[] => [
  path.join(homeDirectory, ".local/bin"),
  path.join(homeDirectory, "bin"),
  SYSTEM_DIRECTORY,
  "/opt/homebrew/bin",
];

export interface InstallCommandOptions {
  resourcesPath: string;
  homeDirectory: string;
  /** The PATH of the user's shell, which an app opened from the Dock does not have itself. */
  shellPath(): Promise<string>;
  /** Links `target` at /usr/local/bin/motif after the user allows it; false when they cancel. */
  linkAsAdministrator?(target: string): Promise<boolean>;
}

/**
 * Whether Motif may put its link here: nothing is there, or a link from an earlier copy of
 * the app. Any other `motif` belongs to someone else.
 */
async function isFree(file: string): Promise<boolean> {
  try {
    if (!(await lstat(file)).isSymbolicLink()) {
      return false;
    }
    return (await readlink(file)).endsWith(".app/Contents/Resources/bin/motif");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}

const isWritable = (directory: string): Promise<boolean> =>
  access(directory, constants.W_OK).then(
    () => true,
    () => false,
  );

/** Runs `ln` through macOS's own administrator prompt. */
export const linkWithPrompt = (target: string): Promise<boolean> =>
  new Promise((resolve, reject) => {
    execFile(
      "/usr/bin/osascript",
      [
        "-e",
        "on run argv",
        "-e",
        `do shell script "mkdir -p ${SYSTEM_DIRECTORY} && ln -sfn " & quoted form of (item 1 of argv) & " ${SYSTEM_DIRECTORY}/motif" with prompt "Motif wants to add the motif command, which your coding agents use to reach it." with administrator privileges`,
        "-e",
        "end run",
        target,
      ],
      (error, _stdout, stderr) => {
        if (!error) {
          resolve(true);
        } else if (stderr.includes("(-128)")) {
          resolve(false);
        } else {
          reject(new Error(stderr.trim() || error.message));
        }
      },
    );
  });

/**
 * Links the app's own `motif` command into a folder on the user's PATH and returns where. The
 * link points into the app, so the command updates along with it. macOS asks for a password
 * only when none of the user's own folders will do.
 */
export async function installCommand({
  resourcesPath,
  homeDirectory,
  shellPath,
  linkAsAdministrator = linkWithPrompt,
}: InstallCommandOptions): Promise<string> {
  // Opened from the disk image, or moved aside by macOS: the app is not at this path for long.
  if (
    resourcesPath.startsWith("/Volumes/") ||
    resourcesPath.includes("/AppTranslocation/")
  ) {
    throw new Error(
      "Move Motif to your Applications folder and open it from there first. The motif command runs from the app, so the app has to stay in one place.",
    );
  }
  const target = bundledCommand(resourcesPath);
  const onPath = new Set(
    (await shellPath())
      .split(":")
      .filter(Boolean)
      .map((directory) => path.resolve(directory)),
  );
  for (const directory of commandDirectories(homeDirectory)) {
    const link = path.join(directory, "motif");
    if (
      onPath.has(directory) &&
      (await isWritable(directory)) &&
      (await isFree(link))
    ) {
      await rm(link, { force: true });
      await symlink(target, link);
      return link;
    }
  }
  const link = path.join(SYSTEM_DIRECTORY, "motif");
  if (!(await isFree(link))) {
    throw new Error(
      `${link} is not Motif's, so it was left alone. Move it away, then try again.`,
    );
  }
  if (!(await linkAsAdministrator(target))) {
    throw new Error(
      "The motif command was not installed, so nothing was changed. Agents need it to start Motif.",
    );
  }
  return link;
}

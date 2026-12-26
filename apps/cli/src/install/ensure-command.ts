import { findMotifCommand, type MotifCommand } from "./find-motif-command";

/** Puts the `motif` command on the user's PATH and resolves where; rejects with a message for the user. */
export type CommandInstaller = () => Promise<string>;

/**
 * Installs the `motif` command when the user's shell has none, since agent configs start
 * Motif with it. Resolves the new command's path, or null when one was already there, which
 * is left alone wherever it came from.
 */
export async function ensureMotifCommand(
  install: CommandInstaller,
  find: () => Promise<MotifCommand | null> = findMotifCommand,
): Promise<string | null> {
  if (await find()) {
    return null;
  }
  const installed = await install();
  if (!(await find())) {
    throw new Error(
      `Motif put its command at ${installed}, but your shell does not find it. Add ${installed.replace(/\/[^/]*$/, "")} to your PATH, then connect again.`,
    );
  }
  return installed;
}

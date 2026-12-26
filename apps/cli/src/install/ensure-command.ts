import type { InstallStep } from "@motif/session";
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
  onStep: (step: InstallStep) => void = () => {},
  find: () => Promise<MotifCommand | null> = findMotifCommand,
): Promise<string | null> {
  onStep({ kind: "note", text: "Looking for the motif command in your shell" });
  const existing = await find();
  if (existing) {
    onStep({
      kind: "kept",
      text: "The motif command is there",
      file: existing.path,
    });
    return null;
  }
  onStep({
    kind: "note",
    text: "Not found. Adding it to your PATH; macOS may ask for your password",
  });
  const installed = await install();
  if (!(await find())) {
    throw new Error(
      `Motif put its command at ${installed}, but your shell does not find it. Add ${installed.replace(/\/[^/]*$/, "")} to your PATH, then connect again.`,
    );
  }
  onStep({ kind: "done", text: "Added the motif command", file: installed });
  return installed;
}

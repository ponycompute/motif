import { execFile } from "node:child_process";

export interface MotifCommand {
  path: string;
  version: string | null;
}

/** Runs a shell command line and resolves its combined output; never rejects. */
export type ShellRunner = (commandLine: string) => Promise<string>;

const SHELL_TIMEOUT_MS = 5000;

/**
 * Runs the line in the user's interactive login shell, because an agent finds `motif` on
 * the PATH its shell sets up (nvm and the like live in .zshrc), which an app opened from
 * the Dock does not have.
 */
export const userShellRunner: ShellRunner = (commandLine) =>
  new Promise((resolve) => {
    const shell =
      process.platform === "win32"
        ? (process.env.ComSpec ?? "cmd.exe")
        : (process.env.SHELL ?? "/bin/sh");
    const args =
      process.platform === "win32"
        ? ["/d", "/s", "/c", commandLine]
        : ["-ilc", commandLine];
    execFile(
      shell,
      args,
      { timeout: SHELL_TIMEOUT_MS, windowsHide: true },
      (_error, stdout, stderr) => resolve(`${stdout}\n${stderr}`),
    );
  });

/** Where the `motif` command is in the user's shell and its version, or null when it is missing. */
export async function findMotifCommand(
  run: ShellRunner = userShellRunner,
): Promise<MotifCommand | null> {
  const lookup =
    process.platform === "win32"
      ? "where motif && motif --version"
      : "command -v motif && motif --version 2>&1";
  const lines = (await run(lookup))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  // Shell start-up files can print anything, so look for the lines that fit.
  const found = lines.find((line) =>
    /^(\/|[A-Za-z]:\\).*[\\/]motif(\.cmd|\.exe)?$/.test(line),
  );
  if (!found) {
    return null;
  }
  const version = lines.find((line) => /^\d+\.\d+\.\d+\S*$/.test(line));
  return { path: found, version: version ?? null };
}

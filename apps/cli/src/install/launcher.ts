/** How an agent's MCP config starts Motif: a command, and the arguments that go before "mcp". */
export interface Launcher {
  command: string;
  args: string[];
}

/** The `motif` command a global install (`npm install -g`) puts on the PATH. */
export const INSTALLED_LAUNCHER: Launcher = { command: "motif", args: [] };

export function npxLauncher(packageName: string): Launcher {
  return { command: "npx", args: ["-y", packageName] };
}

/** Package runners (npx, pnpm dlx, bunx) unpack into throwaway folders like these. */
const PACKAGE_RUNNER_PATH = /[\\/](_npx|dlx)[\\/]|[\\/]bunx-/;

/**
 * Agent configs start Motif the way this run was started: through npx when it came from a
 * package runner, otherwise through the installed `motif` command. Writing npx for an
 * installed copy would fetch the package from the registry instead, or fail when it is not
 * published.
 */
export function launcherFor(options: {
  /** The running script, process.argv[1]. */
  scriptPath: string;
  env: Record<string, string | undefined>;
  packageName: string;
}): Launcher {
  const viaRunner =
    options.env.npm_command === "exec" ||
    PACKAGE_RUNNER_PATH.test(options.scriptPath);
  return viaRunner ? npxLauncher(options.packageName) : INSTALLED_LAUNCHER;
}

/** A Motif subcommand as the user would type it, such as "motif export". */
export function commandLine(
  launcher: Launcher,
  ...subcommand: string[]
): string {
  return [
    launcher.command,
    ...launcher.args.filter((arg) => arg !== "-y"),
    ...subcommand,
  ].join(" ");
}

/** The config entry that starts Motif's MCP server. */
export function mcpServerEntry(
  launcher: Launcher,
  extraArgs: string[] = [],
): Launcher {
  return {
    command: launcher.command,
    args: [...launcher.args, "mcp", ...extraArgs],
  };
}

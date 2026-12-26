import {
  type ShellRunner,
  userShellRunner,
} from "../install/find-motif-command";

const MARKER = "__MOTIF_ENV__";

/** Reads `env -0` output printed between two markers, ignoring whatever start-up files print. */
export function parseMarkedEnv(output: string): Record<string, string> | null {
  const start = output.indexOf(MARKER);
  const end = output.indexOf(MARKER, start + MARKER.length);
  if (start === -1 || end === -1) {
    return null;
  }
  const env: Record<string, string> = {};
  for (const pair of output.slice(start + MARKER.length, end).split("\0")) {
    const equals = pair.indexOf("=");
    if (equals > 0) {
      env[pair.slice(0, equals)] = pair.slice(equals + 1);
    }
  }
  return env;
}

/**
 * The environment agents run with. An app opened from the Dock has a bare PATH and none
 * of the user's shell variables (ANTHROPIC_API_KEY and the like), so on macOS and Linux
 * it is read from the user's login shell, over this process's own.
 */
export async function loginShellEnv(
  run: ShellRunner = userShellRunner,
  base: NodeJS.ProcessEnv = process.env,
): Promise<NodeJS.ProcessEnv> {
  // Set when this runs on the app's own Node.js; an Electron app an agent starts would not
  // open with it.
  const { ELECTRON_RUN_AS_NODE: _, ...own } = base;
  if (process.platform === "win32") {
    return own;
  }
  const shellEnv = parseMarkedEnv(
    await run(`printf ${MARKER}; env -0; printf ${MARKER}`),
  );
  delete shellEnv?.ELECTRON_RUN_AS_NODE;
  return { ...own, ...shellEnv };
}

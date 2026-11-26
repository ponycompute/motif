import path from "node:path";

export interface SmokeOptions {
  projectDirectory: string;
}

/**
 * Smoke-test mode opens one project in a hidden window, reports on stdout whether the editor
 * came up, and quits. Set MOTIF_DESKTOP_SMOKE=1 and MOTIF_DESKTOP_PROJECT=<dir>.
 */
export function readSmokeOptions(
  env: Record<string, string | undefined>,
): SmokeOptions | null {
  if (env.MOTIF_DESKTOP_SMOKE !== "1") {
    return null;
  }
  if (!env.MOTIF_DESKTOP_PROJECT) {
    throw new Error(
      "MOTIF_DESKTOP_SMOKE=1 needs MOTIF_DESKTOP_PROJECT=<project folder>.",
    );
  }
  return { projectDirectory: path.resolve(env.MOTIF_DESKTOP_PROJECT) };
}

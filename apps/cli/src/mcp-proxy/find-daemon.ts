import { spawn } from "node:child_process";
import type { DaemonInfo, ProjectFiles } from "../project/project-files";

const START_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 150;

async function isAlive(info: DaemonInfo): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${info.port}/health`, {
      signal: AbortSignal.timeout(1000),
    });
    const body = (await response.json()) as { name?: string; pid?: number };
    // The pid check rules out a stale file whose port now belongs to some other process.
    return body.name === "motif" && body.pid === info.pid;
  } catch {
    return false;
  }
}

export async function findDaemon(
  files: ProjectFiles,
): Promise<DaemonInfo | null> {
  const info = await files.readDaemon();
  return info && (await isAlive(info)) ? info : null;
}

/** Returns the project's running daemon, starting one in the background if there is none. */
export async function ensureDaemon(
  files: ProjectFiles,
  projectDirectory: string,
): Promise<DaemonInfo> {
  const running = await findDaemon(files);
  if (running) {
    return running;
  }
  const child = spawn(process.execPath, [process.argv[1], "serve"], {
    cwd: projectDirectory,
    detached: true,
    stdio: "ignore",
  });
  child.unref();

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    const started = await findDaemon(files);
    if (started) {
      return started;
    }
  }
  throw new Error(
    `The Motif daemon did not start within ${START_TIMEOUT_MS / 1000} s. Run "motif serve" in ${projectDirectory} to see why.`,
  );
}

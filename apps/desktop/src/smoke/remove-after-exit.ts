import { spawn } from "node:child_process";

// Runs in a separate process, as Node: waits for the app to exit, then deletes the folder.
const REAPER = `
const { rmSync } = require("node:fs");
const [pid, directory] = process.argv.slice(1);
const timer = setInterval(() => {
  try {
    process.kill(Number(pid), 0);
  } catch {
    clearInterval(timer);
    setTimeout(() => rmSync(directory, { recursive: true, force: true }), 1000);
  }
}, 200);
`;

/**
 * Deletes a folder once this process has exited. Chromium writes its profile back while it
 * shuts down, so the smoke test's throwaway profile cannot be removed from inside the app.
 */
export function removeAfterExit(directory: string): void {
  spawn(process.execPath, ["-e", REAPER, String(process.pid), directory], {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
  }).unref();
}

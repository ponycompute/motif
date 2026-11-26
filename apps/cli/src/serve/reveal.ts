import { spawn } from "node:child_process";

/** Opens a folder in Finder, Explorer or the desktop's file manager. */
export function revealInFileManager(directory: string): void {
  const opener =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "explorer"
        : "xdg-open";
  const child = spawn(opener, [directory], {
    detached: true,
    stdio: "ignore",
  });
  child.on("error", () => {});
  child.unref();
}

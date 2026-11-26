import { existsSync } from "node:fs";
import path from "node:path";

export interface AppLocation {
  isPackaged: boolean;
  /** Electron's resources folder inside the packaged app. */
  resourcesPath: string;
  /** The folder holding the bundled main process: apps/desktop/dist in the repository. */
  mainDirectory: string;
}

/**
 * The built editor the app serves: an extra resource in the packaged app, or the editor
 * app's own build output when running from the repository.
 */
export function editorDirectoryFor(location: AppLocation): string {
  return location.isPackaged
    ? path.join(location.resourcesPath, "editor")
    : path.resolve(location.mainDirectory, "../../editor/dist");
}

export function assertEditorBuilt(editorDirectory: string): void {
  if (!existsSync(path.join(editorDirectory, "index.html"))) {
    throw new Error(
      `The editor is not built: there is no index.html in ${editorDirectory}. Run "bun run build:editor" in the repository.`,
    );
  }
}

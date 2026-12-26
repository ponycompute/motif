import path from "node:path";
import type { CommandInstaller } from "@motif/cli/ensure-command";
import { BrowserWindow, nativeTheme, shell, type WebContents } from "electron";
import { navigationAction } from "../window/navigation";
import {
  editorUrlForWindow,
  fullScreenScript,
  TRAFFIC_LIGHT_POSITION,
  usesInsetTitleBar,
} from "../window/title-bar";
import { createKeptDaemons } from "./kept-daemons";
import { connectProject, type ProjectConnection } from "./project-daemon";

export interface ProjectWindow {
  projectDirectory: string;
  window: BrowserWindow;
  connection: ProjectConnection;
}

export interface ProjectWindowsOptions {
  editorDirectory: string;
  settingsFile?: string;
  installCommand?: CommandInstaller;
  /** How often a daemon kept running for agents checks whether they are done. Defaults to a minute. */
  idleCheckMs?: number;
  /** False in smoke-test mode: windows load but never appear. */
  showWindows: boolean;
  log: (message: string) => void;
}

export interface ProjectWindows {
  /** Opens the project's window, or focuses it if it is already open. */
  open(projectDirectory: string): Promise<ProjectWindow>;
  /** The project shown in a window, or else the one used most recently. */
  projectFor(window: BrowserWindow | undefined): ProjectWindow | undefined;
  focusAny(): boolean;
  count(): number;
  /** Projects whose window is closed but whose daemon stays up for a connected agent. */
  backgroundCount(): number;
  /** Stops every daemon this app started, waiting until each has saved. */
  closeAll(): Promise<void>;
}

function keepToEditor(contents: WebContents, editorOrigin: string): void {
  const openExternally = (url: string): void => {
    if (navigationAction(url, editorOrigin) === "open-externally") {
      void shell.openExternal(url);
    }
  };
  // One window per project, so pages never get to open windows of their own.
  contents.setWindowOpenHandler(({ url }) => {
    openExternally(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event) => {
    if (navigationAction(event.url, editorOrigin) !== "stay") {
      event.preventDefault();
      openExternally(event.url);
    }
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
}

export function createProjectWindows(
  options: ProjectWindowsOptions,
): ProjectWindows {
  const windows = new Map<string, Promise<ProjectWindow>>();
  const opened = new Map<string, ProjectWindow>();
  const closing = new Set<Promise<void>>();
  let lastFocused: ProjectWindow | undefined;

  const reveal = (window: BrowserWindow): void => {
    if (!options.showWindows) {
      return;
    }
    if (window.isMinimized()) {
      window.restore();
    }
    window.show();
    window.focus();
  };

  const stop = (connection: ProjectConnection): void => {
    const done = connection
      .close()
      .catch((error: unknown) =>
        options.log(`Stopping the Motif daemon failed: ${String(error)}`),
      )
      .finally(() => closing.delete(done));
    closing.add(done);
  };

  const kept = createKeptDaemons<ProjectConnection>({
    stop,
    log: options.log,
    checkEveryMs: options.idleCheckMs ?? 60_000,
  });

  const create = async (projectDirectory: string): Promise<ProjectWindow> => {
    const connection =
      kept.take(projectDirectory) ??
      (await connectProject({
        projectDirectory,
        editorDirectory: options.editorDirectory,
        settingsFile: options.settingsFile,
        installCommand: options.installCommand,
        log: options.log,
      }));
    const window = new BrowserWindow({
      title: path.basename(projectDirectory),
      width: 1280,
      height: 820,
      minWidth: 720,
      minHeight: 480,
      show: false,
      // The editor's background, so the window never flashes white while it loads.
      // The editor's window colour in each scheme, shown until the page paints.
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#232323" : "#ffffff",
      ...(usesInsetTitleBar(process.platform)
        ? {
            titleBarStyle: "hidden" as const,
            trafficLightPosition: TRAFFIC_LIGHT_POSITION,
          }
        : {}),
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // A hidden smoke-test window would otherwise have its timers throttled.
        backgroundThrottling: options.showWindows,
      },
    });
    const projectWindow: ProjectWindow = {
      projectDirectory,
      window,
      connection,
    };
    if (process.platform === "darwin") {
      window.setRepresentedFilename(projectDirectory);
    }
    // The title names the project, not the page.
    window.on("page-title-updated", (event) => event.preventDefault());
    window.on("focus", () => {
      lastFocused = projectWindow;
    });
    window.once("ready-to-show", () => reveal(window));
    window.on("closed", () => {
      windows.delete(projectDirectory);
      opened.delete(projectDirectory);
      if (lastFocused === projectWindow) {
        lastFocused = undefined;
      }
      if (connection.owned && connection.activeAgents() > 0) {
        kept.keep(projectDirectory, connection);
      } else {
        stop(connection);
      }
    });
    keepToEditor(window.webContents, new URL(connection.editorUrl).origin);
    const tellFullScreen = (): void => {
      void window.webContents
        .executeJavaScript(fullScreenScript(window.isFullScreen()))
        .catch(() => {});
    };
    window.on("enter-full-screen", tellFullScreen);
    window.on("leave-full-screen", tellFullScreen);
    window.webContents.on("did-finish-load", tellFullScreen);

    try {
      await window.loadURL(
        editorUrlForWindow(connection.editorUrl, process.platform),
      );
    } catch (error) {
      window.destroy();
      throw error;
    }
    opened.set(projectDirectory, projectWindow);
    lastFocused = projectWindow;
    return projectWindow;
  };

  return {
    async open(directory) {
      const projectDirectory = path.resolve(directory);
      let opening = windows.get(projectDirectory);
      if (!opening) {
        opening = create(projectDirectory);
        windows.set(projectDirectory, opening);
        opening.catch(() => windows.delete(projectDirectory));
      }
      const projectWindow = await opening;
      reveal(projectWindow.window);
      return projectWindow;
    },
    projectFor(window) {
      const shown = [...opened.values()].find(
        (entry) => entry.window === window,
      );
      return shown ?? lastFocused ?? [...opened.values()].at(-1);
    },
    focusAny() {
      const target = lastFocused ?? [...opened.values()].at(-1);
      if (target) {
        reveal(target.window);
      }
      return target !== undefined;
    },
    count: () => windows.size,
    backgroundCount: () => kept.size(),
    async closeAll() {
      const projects = await Promise.allSettled(windows.values());
      for (const project of projects) {
        if (project.status === "fulfilled") {
          stop(project.value.connection);
        }
      }
      for (const connection of kept.drain()) {
        stop(connection);
      }
      await Promise.all(closing);
    },
  };
}

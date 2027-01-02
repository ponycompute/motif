import { mkdtempSync } from "node:fs";
import { stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CommandInstaller } from "@motif/cli/ensure-command";
import type { AgentName } from "@motif/cli/install";
import { INSTALLED_LAUNCHER } from "@motif/cli/install";
import { loginShellEnv } from "@motif/cli/login-shell-env";
import { app, type BrowserWindow, clipboard, dialog } from "electron";
import { connectAgent } from "./agents/connect-agent";
import { installCommand } from "./agents/install-command";
import { AGENT_LABELS, mcpCommand } from "./agents/install-summary";
import { setAppMenu } from "./menu/app-menu";
import {
  assertEditorBuilt,
  editorDirectoryFor,
} from "./projects/editor-directory";
import {
  createProjectWindows,
  type ProjectWindows,
} from "./projects/project-windows";
import { createRecentProjects, displayPath } from "./projects/recent-projects";
import { removeAfterExit } from "./smoke/remove-after-exit";
import { readSmokeOptions, type SmokeOptions } from "./smoke/smoke-options";
import { runSmokeTest } from "./smoke/smoke-test";
import { startAutoUpdate } from "./update/auto-update";

const log = (message: string): void => {
  process.stderr.write(`${message}\n`);
};

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function findEditorDirectory(): string {
  const editorDirectory = editorDirectoryFor({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    mainDirectory: path.dirname(fileURLToPath(import.meta.url)),
  });
  assertEditorBuilt(editorDirectory);
  return editorDirectory;
}

/** Beside the app's other data, where the CLI's daemons look for it too on macOS. */
const settingsFile = (): string =>
  path.join(app.getPath("userData"), "settings.json");

/** Links the motif command in the app into the PATH. Only a packaged app on macOS has one. */
function commandInstaller(): CommandInstaller | undefined {
  if (!app.isPackaged || process.platform !== "darwin") {
    return undefined;
  }
  let installing: Promise<string> | null = null;
  return () => {
    // Two windows asking at once share one password prompt.
    installing ??= installCommand({
      resourcesPath: process.resourcesPath,
      homeDirectory: homedir(),
      shellPath: async () => (await loginShellEnv()).PATH ?? "",
    }).finally(() => {
      installing = null;
    });
    return installing;
  };
}

/** The editor page opens its settings or its export dialog when it sees these events. */
const OPEN_SETTINGS_SCRIPT =
  'window.dispatchEvent(new Event("motif:open-settings"))';
const OPEN_EXPORT_SCRIPT =
  'window.dispatchEvent(new Event("motif:open-export"))';

let projects: ProjectWindows | undefined;
let quitting = false;
let readyToQuit = false;

/** Quits only after every daemon this app started has saved and stopped. */
async function quit(exitCode: number): Promise<void> {
  if (quitting) {
    return;
  }
  await prepareToQuit();
  if (exitCode === 0) {
    app.quit();
  } else {
    app.exit(exitCode);
  }
}

/** Stops the daemons and lets the next quit through, for a quit Motif does not start itself. */
async function prepareToQuit(): Promise<void> {
  if (quitting) {
    return;
  }
  quitting = true;
  try {
    await projects?.closeAll();
  } catch (error) {
    log(`Stopping the Motif daemons failed: ${errorMessage(error)}`);
  }
  readyToQuit = true;
}

function handleQuit(): void {
  app.on("before-quit", (event) => {
    if (!readyToQuit) {
      event.preventDefault();
      void quit(0);
    }
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => void quit(0));
  }
}

function runSmoke(smoke: SmokeOptions): void {
  // A throwaway profile: the smoke test never reads or writes the user's recent projects.
  const userData = mkdtempSync(path.join(tmpdir(), "motif-desktop-smoke-"));
  app.setPath("userData", userData);
  if (process.platform === "darwin") {
    app.setActivationPolicy("accessory");
  }

  removeAfterExit(userData);
  let reported = false;
  const report = (line: object, exitCode: number): void => {
    if (reported) {
      return;
    }
    reported = true;
    process.stdout.write(
      `${JSON.stringify(line)}\n`,
      () => void quit(exitCode),
    );
  };
  const fail = (error: unknown): void =>
    report({ ok: false, error: errorMessage(error) }, 1);
  process.on("uncaughtException", fail);
  process.on("unhandledRejection", fail);
  const timeout = setTimeout(
    () => fail(new Error("The smoke test timed out.")),
    60_000,
  );

  handleQuit();
  app.on("window-all-closed", () => {});
  app
    .whenReady()
    .then(async () => {
      projects = createProjectWindows({
        editorDirectory: findEditorDirectory(),
        settingsFile: settingsFile(),
        showWindows: false,
        log,
      });
      const result = await runSmokeTest(projects, smoke.projectDirectory);
      clearTimeout(timeout);
      report(result, 0);
    })
    .catch(fail);
}

/** The normal app, once Electron is ready. */
async function startApp(): Promise<void> {
  const installMotifCommand = commandInstaller();
  const windows = createProjectWindows({
    editorDirectory: findEditorDirectory(),
    settingsFile: settingsFile(),
    installCommand: installMotifCommand,
    showWindows: true,
    log,
  });
  projects = windows;
  const recent = createRecentProjects(
    path.join(app.getPath("userData"), "recent-projects.json"),
  );
  let launching: Promise<void> | null = null;

  const runInEditor = (
    window: BrowserWindow | undefined,
    script: string,
  ): void => {
    const target = windows.projectFor(window)?.window;
    if (target) {
      target.focus();
      void target.webContents.executeJavaScript(script);
    }
  };

  const refreshMenu = async (): Promise<void> => {
    const list = await recent.list();
    setAppMenu(
      list.map((projectDirectory) => ({
        projectDirectory,
        label: displayPath(projectDirectory, homedir()),
      })),
      {
        chooseProject: () => void chooseAndOpen(),
        openRecent: (projectDirectory) => void openProject(projectDirectory),
        clearRecent: () => void recent.clear().then(refreshMenu),
        connectAgent: (agent, window) =>
          void connectFocusedProject(agent, window),
        copyMcpCommand: () =>
          clipboard.writeText(mcpCommand(INSTALLED_LAUNCHER)),
        openSettings: (window) => runInEditor(window, OPEN_SETTINGS_SCRIPT),
        openExport: (window) => runInEditor(window, OPEN_EXPORT_SCRIPT),
      },
    );
  };

  const openProject = async (directory: string): Promise<boolean> => {
    const projectDirectory = path.resolve(directory);
    try {
      const folder = await stat(projectDirectory).catch(() => null);
      if (!folder?.isDirectory()) {
        await recent.remove(projectDirectory);
        await refreshMenu();
        throw new Error(
          `${displayPath(projectDirectory, homedir())} is not a folder any more.`,
        );
      }
      await windows.open(projectDirectory);
      await recent.add(projectDirectory);
      await refreshMenu();
      return true;
    } catch (error) {
      showError(
        `Motif could not open ${path.basename(projectDirectory)}`,
        error,
      );
      return false;
    }
  };

  const chooseProjectDirectory = async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      title: "Choose your game project folder",
      message: "Choose your game project folder",
      buttonLabel: "Open",
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  };

  const chooseAndOpen = async (): Promise<void> => {
    const chosen = await chooseProjectDirectory();
    if (chosen) {
      await openProject(chosen);
    }
  };

  // The most recent project, or else the folder chooser. Choosing nothing while no project
  // is open quits, since there is nothing else to show.
  const launch = (): Promise<void> => {
    launching ??= (async () => {
      const last = await recent.mostRecentExisting();
      if (last && (await openProject(last))) {
        return;
      }
      app.focus({ steal: true });
      for (;;) {
        const chosen = await chooseProjectDirectory();
        if (!chosen) {
          if (windows.count() === 0) {
            await quit(0);
          }
          return;
        }
        if (await openProject(chosen)) {
          return;
        }
      }
    })().finally(() => {
      launching = null;
    });
    return launching;
  };

  const connectFocusedProject = async (
    agent: AgentName,
    window: BrowserWindow | undefined,
  ): Promise<void> => {
    const project = windows.projectFor(window);
    // Claude Code and Codex are connected user-wide, so they need no open project.
    if (agent === "claude" || agent === "codex") {
      try {
        await connectAgent(
          agent,
          project?.projectDirectory ?? homedir(),
          project?.window,
          installMotifCommand,
        );
      } catch (error) {
        showError(`Motif could not connect ${AGENT_LABELS[agent]}`, error);
      }
      return;
    }
    if (!project) {
      await dialog.showMessageBox({
        type: "info",
        message: "Open a project first.",
        detail: `Motif connects ${AGENT_LABELS[agent]} to the game project you have open.`,
      });
      return;
    }
    try {
      await connectAgent(
        agent,
        project.projectDirectory,
        project.window,
        installMotifCommand,
      );
    } catch (error) {
      showError(`Motif could not connect ${AGENT_LABELS[agent]}`, error);
    }
  };

  app.on("second-instance", () => {
    if (!windows.focusAny()) {
      void launch();
    }
  });
  app.on("activate", () => {
    if (windows.count() === 0) {
      void launch();
    }
  });
  await refreshMenu();
  startAutoUpdate({ log, prepareToQuit });
  await launch();
}

function showError(title: string, error: unknown): void {
  log(`${title}: ${errorMessage(error)}`);
  dialog.showErrorBox(title, errorMessage(error));
}

function runApp(): void {
  app.setPath("userData", path.join(app.getPath("appData"), "Motif"));
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  process.on("unhandledRejection", (error) =>
    showError("Motif ran into a problem", error),
  );
  handleQuit();
  app.on("window-all-closed", () => {
    // macOS apps stay open without windows; elsewhere the app lives on only while an agent needs it.
    if (
      process.platform !== "darwin" &&
      (projects?.backgroundCount() ?? 0) === 0
    ) {
      void quit(0);
    }
  });
  app
    .whenReady()
    .then(startApp)
    .catch((error: unknown) => {
      showError("Motif could not start", error);
      void quit(1);
    });
}

function main(): void {
  app.setName("Motif");
  let smoke: SmokeOptions | null;
  try {
    smoke = readSmokeOptions(process.env);
  } catch (error) {
    process.stdout.write(
      `${JSON.stringify({ ok: false, error: errorMessage(error) })}\n`,
    );
    app.exit(1);
    return;
  }
  if (smoke) {
    runSmoke(smoke);
  } else {
    runApp();
  }
}

main();

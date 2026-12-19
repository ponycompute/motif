import { app, dialog } from "electron";
import electronUpdater from "electron-updater";

const { autoUpdater } = electronUpdater;

/** Signed releases are published as GitHub Releases of this repository. */
const FEED = {
  provider: "github",
  owner: "ponycompute",
  repo: "motif",
} as const;

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export interface AutoUpdateOptions {
  log(message: string): void;
  /** Stops what must stop before the app quits, such as the project daemons. */
  prepareToQuit(): Promise<void>;
}

/**
 * Checks GitHub Releases for a newer Motif, downloads it in the background and offers to
 * restart into it. An update not installed now is installed the next time Motif quits.
 * Only a packaged macOS app updates: Squirrel.Mac needs the signed app.
 */
export function startAutoUpdate(options: AutoUpdateOptions): void {
  if (!app.isPackaged || process.platform !== "darwin") {
    return;
  }
  autoUpdater.setFeedURL(FEED);
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;

  let offered = false;
  autoUpdater.on("error", (error) => {
    options.log(`Checking for a Motif update failed: ${error.message}`);
  });
  autoUpdater.on("update-downloaded", (info) => {
    if (offered) {
      return;
    }
    offered = true;
    void dialog
      .showMessageBox({
        type: "info",
        message: `Motif ${info.version} is ready to install.`,
        detail:
          "Restart Motif to use it now, or it installs the next time you quit.",
        buttons: ["Restart Now", "Later"],
        defaultId: 0,
        cancelId: 1,
      })
      .then(async ({ response }) => {
        if (response === 0) {
          await options.prepareToQuit();
          autoUpdater.quitAndInstall();
        }
      });
  });

  const check = (): void => {
    autoUpdater.checkForUpdates().catch((error: unknown) => {
      options.log(
        `Checking for a Motif update failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  };
  check();
  setInterval(check, CHECK_INTERVAL_MS).unref();
}

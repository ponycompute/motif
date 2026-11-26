import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import {
  mergeSettings,
  readSettings,
  type Settings,
  type SettingsPatch,
} from "@motif/session";

export interface SettingsStore {
  /** Read fresh each time: another project's daemon may have changed the file. */
  load(): Promise<Settings>;
  update(patch: SettingsPatch): Promise<Settings>;
}

/**
 * The user's settings file, beside the desktop app's own data so both editors share it:
 * ~/Library/Application Support/Motif on macOS, %APPDATA%\\Motif on Windows,
 * ~/.config/motif elsewhere. MOTIF_SETTINGS_FILE overrides it.
 */
export function defaultSettingsFile(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): string {
  if (env.MOTIF_SETTINGS_FILE) {
    return path.resolve(env.MOTIF_SETTINGS_FILE);
  }
  if (platform === "darwin") {
    return path.join(
      home,
      "Library",
      "Application Support",
      "Motif",
      "settings.json",
    );
  }
  if (platform === "win32") {
    return path.join(
      env.APPDATA ?? path.join(home, "AppData", "Roaming"),
      "Motif",
      "settings.json",
    );
  }
  return path.join(
    env.XDG_CONFIG_HOME ?? path.join(home, ".config"),
    "motif",
    "settings.json",
  );
}

export function createSettingsStore(file: string): SettingsStore {
  const load = async (): Promise<Settings> => {
    try {
      return readSettings(JSON.parse(await readFile(file, "utf8")));
    } catch {
      // Missing or unreadable: start from the defaults rather than refuse to run.
      return readSettings(undefined);
    }
  };
  // Updates in this process run one at a time, so none is lost to another's write.
  let queue: Promise<unknown> = Promise.resolve();
  return {
    load,
    update(patch) {
      const next = queue.then(async () => {
        const settings = mergeSettings(await load(), patch);
        await mkdir(path.dirname(file), { recursive: true });
        // Written beside the file and renamed over it, so a reader never sees half of it.
        const temporary = `${file}.${process.pid}.tmp`;
        await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`);
        await rename(temporary, file);
        return settings;
      });
      queue = next.catch(() => {});
      return next;
    },
  };
}

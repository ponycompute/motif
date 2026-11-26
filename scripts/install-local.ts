/**
 * Installs Motif on this machine from the repository, as the published package and app
 * would be: the `motif` command (npm install -g of the packed CLI) and Motif.app in
 * /Applications. Run again after changes to update both.
 *
 *   bun run install:local            both
 *   bun run install:local --no-app   only the motif command
 *   bun run install:local --no-cli   only the app
 */
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { $ } from "bun";

const root = path.resolve(import.meta.dir, "..");
const flags = new Set(process.argv.slice(2));
const withCli = !flags.has("--no-cli");
const withApp = !flags.has("--no-app");
const APP_ID = "dev.motif.desktop";
const installedApp = "/Applications/Motif.app";

async function installCli(): Promise<void> {
  await $`bun run build`.cwd(root);
  const packDirectory = await mkdtemp(path.join(tmpdir(), "motif-pack-"));
  try {
    const packed = (
      await $`npm pack --silent --pack-destination ${packDirectory}`
        .cwd(path.join(root, "apps/cli/dist"))
        .text()
    ).trim();
    await $`npm install --global ${path.join(packDirectory, packed)}`;
  } finally {
    await rm(packDirectory, { recursive: true, force: true });
  }
  const where = (await $`which motif`.nothrow().text()).trim();
  if (!where) {
    throw new Error(
      "npm installed Motif, but no motif command is on the PATH. Check `npm prefix -g`.",
    );
  }
  console.log(`Installed the motif command: ${where}`);
}

async function builtApp(): Promise<string> {
  const release = path.join(root, "apps/desktop/release");
  for (const entry of await readdir(release)) {
    const app = path.join(release, entry, "Motif.app");
    if (entry.startsWith("mac") && existsSync(app)) {
      return app;
    }
  }
  throw new Error(`No Motif.app under ${release} after the build.`);
}

async function installApp(): Promise<void> {
  if (process.platform !== "darwin") {
    console.log("Skipping the desktop app: the build is macOS-only for now.");
    return;
  }
  await $`bun run desktop:build`.cwd(root);
  const app = await builtApp();
  if (existsSync(installedApp)) {
    const id = (
      await $`defaults read ${path.join(installedApp, "Contents/Info")} CFBundleIdentifier`
        .nothrow()
        .text()
    ).trim();
    if (id !== APP_ID) {
      throw new Error(
        `${installedApp} is another app (${id || "unknown"}), so it was left alone.`,
      );
    }
    await rm(installedApp, { recursive: true, force: true });
  }
  // ditto keeps the bundle's symlinks and signature intact.
  await $`ditto ${app} ${installedApp}`;
  await $`codesign --verify --deep ${installedApp}`;
  console.log(`Installed the app: ${installedApp}`);
}

if (withCli) {
  await installCli();
}
if (withApp) {
  await installApp();
}

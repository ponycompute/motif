import { expect, test } from "bun:test";
import {
  lstat,
  mkdir,
  mkdtemp,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { installCommand } from "./install-command";

const RESOURCES = "/Applications/Motif.app/Contents/Resources";
const COMMAND = `${RESOURCES}/bin/motif`;

async function withHome(body: (home: string) => Promise<void>): Promise<void> {
  const home = await mkdtemp(path.join(tmpdir(), "motif-command-"));
  try {
    await body(home);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

/** Installs with a PATH, recording what the administrator prompt was asked for. */
async function install(
  homeDirectory: string,
  shellPath: string,
  allow = true,
  resourcesPath = RESOURCES,
) {
  const asked: string[] = [];
  const link = await installCommand({
    resourcesPath,
    homeDirectory,
    shellPath: async () => shellPath,
    linkAsAdministrator: async (target) => {
      asked.push(target);
      return allow;
    },
  });
  return { link, asked };
}

test("links the app's command into the user's own folder without a password", () =>
  withHome(async (home) => {
    const bin = path.join(home, ".local/bin");
    await mkdir(bin, { recursive: true });
    const { link, asked } = await install(home, `/usr/bin:${bin}/`);
    expect(link).toBe(path.join(bin, "motif"));
    expect(await readlink(link)).toBe(COMMAND);
    expect(asked).toEqual([]);
  }));

test("replaces a link left by a copy of the app that has moved", () =>
  withHome(async (home) => {
    const bin = path.join(home, "bin");
    await mkdir(bin);
    await symlink(
      "/Users/sam/Downloads/Motif.app/Contents/Resources/bin/motif",
      path.join(bin, "motif"),
    );
    const { link } = await install(home, bin);
    expect(await readlink(link)).toBe(COMMAND);
  }));

test("asks for a password when no folder of the user's is on the PATH", () =>
  withHome(async (home) => {
    // The folder is there, but a command in it would not be found.
    await mkdir(path.join(home, "bin"));
    const { link, asked } = await install(home, "/usr/bin:/bin");
    expect(link).toBe("/usr/local/bin/motif");
    expect(asked).toEqual([COMMAND]);
    await expect(install(home, "/usr/bin:/bin", false)).rejects.toThrow(
      "nothing was changed",
    );
  }));

test("leaves someone else's motif alone", () =>
  withHome(async (home) => {
    const bin = path.join(home, "bin");
    await mkdir(bin);
    await writeFile(path.join(bin, "motif"), "#!/bin/sh\n");
    const { link } = await install(home, bin);
    expect(link).toBe("/usr/local/bin/motif");
    expect((await lstat(path.join(bin, "motif"))).isFile()).toBe(true);
  }));

test("refuses while the app runs from a place it will not stay in", () =>
  withHome(async (home) => {
    for (const place of [
      "/Volumes/Motif/Motif.app/Contents/Resources",
      "/private/var/folders/x/AppTranslocation/1/d/Motif.app/Contents/Resources",
    ]) {
      await expect(install(home, "/usr/bin", true, place)).rejects.toThrow(
        "Applications folder",
      );
    }
  }));

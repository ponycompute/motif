import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { assertEditorBuilt, editorDirectoryFor } from "./editor-directory";

test("uses the editor shipped in the app's resources when packaged", () => {
  expect(
    editorDirectoryFor({
      isPackaged: true,
      resourcesPath: "/Applications/Motif.app/Contents/Resources",
      mainDirectory: "/Applications/Motif.app/Contents/Resources/app.asar/dist",
    }),
  ).toBe("/Applications/Motif.app/Contents/Resources/editor");
});

test("uses the editor app's build output when running from the repository", () => {
  expect(
    editorDirectoryFor({
      isPackaged: false,
      resourcesPath:
        "/repo/node_modules/electron/dist/Electron.app/Contents/Resources",
      mainDirectory: "/repo/apps/desktop/dist",
    }),
  ).toBe("/repo/apps/editor/dist");
});

test("explains how to build the editor when it is missing", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "motif-editor-"));
  try {
    expect(() => assertEditorBuilt(directory)).toThrow("bun run build:editor");
    await writeFile(path.join(directory, "index.html"), "<!doctype html>");
    expect(() => assertEditorBuilt(directory)).not.toThrow();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

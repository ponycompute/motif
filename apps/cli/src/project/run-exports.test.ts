import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { applyOps, createSprite, serializeSprite } from "@motif/core";
import { createProjectFileAccess } from "./project-file-access";
import { createProjectFiles } from "./project-files";
import { runExports, writeExport } from "./run-exports";

async function withProject(body: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(tmpdir(), "motif-export-"));
  try {
    await body(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("writes every remembered export without a daemon", () =>
  withProject(async (directory) => {
    const sprite = createSprite({
      id: "s",
      name: "coin",
      width: 2,
      height: 2,
      palette: ["#ffcc00"],
    });
    applyOps(sprite, [
      {
        type: "set_pixels",
        target: { layer: "L1", frame: "F1" },
        pixels: [{ x: 0, y: 0, color: 1 }],
      },
      { type: "add_frame", copyOf: "F1" },
      {
        type: "set_export_target",
        target: { format: "png", path: "out/coin.png" },
      },
      {
        type: "set_export_target",
        target: { format: "gif", path: "out/coin.gif" },
      },
    ]);
    const project = createProjectFiles(directory);
    await project.addDocument(serializeSprite(sprite));

    const lines = await runExports(
      project,
      createProjectFileAccess(directory),
      [],
    );
    expect(lines).toHaveLength(2);
    const png = await readFile(path.join(directory, "out/coin.png"));
    expect([...png.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    const gif = await readFile(path.join(directory, "out/coin.gif"));
    expect(gif.subarray(0, 6).toString("latin1")).toBe("GIF89a");

    await expect(
      runExports(project, createProjectFileAccess(directory), ["out/none.png"]),
    ).rejects.toThrow('No remembered export at "out/none.png"');
  }));

test("explains what to do when there is no document or nothing remembered", () =>
  withProject(async (directory) => {
    const project = createProjectFiles(directory);
    const files = createProjectFileAccess(directory);
    await expect(runExports(project, files, [])).rejects.toThrow(
      "There is no Motif document",
    );
    await project.addDocument(
      serializeSprite(
        createSprite({ id: "s", name: "x", width: 1, height: 1, palette: [] }),
      ),
    );
    await expect(runExports(project, files, [])).rejects.toThrow(
      "No document remembers an export",
    );
  }));

test("an export from the editor leaves files that are there alone until told to replace them", () =>
  withProject(async (directory) => {
    const sprite = createSprite({
      id: "s",
      name: "coin",
      width: 2,
      height: 2,
      palette: ["#ffcc00"],
    });
    const files = createProjectFileAccess(directory);
    const target = { format: "spritesheet", path: "coin.png" } as const;
    const json = path.join(directory, "coin.json");
    await writeFile(json, "mine");

    expect(await writeExport(sprite, target, files, false)).toEqual({
      status: "exists",
      paths: ["coin.json"],
    });
    expect(await readFile(json, "utf8")).toBe("mine");
    expect(await files.exists("coin.png")).toBe(false);

    expect(await writeExport(sprite, target, files, true)).toEqual({
      status: "written",
      paths: ["coin.png", "coin.json"],
    });
    expect(await readFile(json, "utf8")).toContain('"frames"');

    // Writing a remembered export again is what remembering it is for.
    applyOps(sprite, [{ type: "set_export_target", target }]);
    expect((await writeExport(sprite, target, files, false)).status).toBe(
      "written",
    );
    // A different format there is not the same export.
    expect(
      (
        await writeExport(
          sprite,
          { format: "png", path: "coin.png" },
          files,
          false,
        )
      ).status,
    ).toBe("exists");
    await expect(
      writeExport(sprite, { format: "png", path: "../coin.png" }, files, true),
    ).rejects.toThrow("inside the project");
  }));

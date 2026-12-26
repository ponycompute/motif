import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createSprite, serializeSprite } from "@motif/core";
import { createProjectFiles } from "./project-files";

async function withProject(body: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(tmpdir(), "motif-files-"));
  try {
    await body(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const sprite = (name: string) =>
  createSprite({ id: name, name, width: 2, height: 2, palette: [] });
const document = (name: string) => serializeSprite(sprite(name));

test("a project from before tabs opens its one document as the first tab", () =>
  withProject(async (directory) => {
    await mkdir(path.join(directory, ".motif"));
    await writeFile(
      path.join(directory, ".motif", "document.json"),
      JSON.stringify(document("hero")),
    );
    const saved = await createProjectFiles(directory).loadWorkspace();
    expect(saved.active).toBe("D1");
    expect(saved.documents.map((entry) => entry.document.name)).toEqual([
      "hero",
    ]);
  }));

test("tabs come back in their saved order, with the one in front", () =>
  withProject(async (directory) => {
    const files = createProjectFiles(directory);
    await files.saveDocument("D1", sprite("hero"));
    await files.saveDocument("D2", sprite("tiles"));
    await files.saveDocument("D7", sprite("coin"));
    await files.saveTabs(["D7", "D1"], "D1");

    const saved = await files.loadWorkspace();
    // A file the order does not mention still opens, at the end.
    expect(saved.documents.map((entry) => entry.id)).toEqual([
      "D7",
      "D1",
      "D2",
    ]);
    expect(saved.active).toBe("D1");

    await files.deleteDocument("D7");
    const after = await files.loadWorkspace();
    expect(after.documents.map((entry) => entry.id)).toEqual(["D1", "D2"]);
  }));

test("adding a document without a daemon puts it in a new tab in front", () =>
  withProject(async (directory) => {
    const files = createProjectFiles(directory);
    expect(await files.addDocument(document("hero"))).toBe("D1");
    expect(await files.addDocument(document("coin"))).toBe("D2");
    const saved = await files.loadWorkspace();
    expect(saved.active).toBe("D2");
    expect(saved.documents.map((entry) => entry.document.name)).toEqual([
      "hero",
      "coin",
    ]);
  }));

test("only document ids name document files", () =>
  withProject(async (directory) => {
    const files = createProjectFiles(directory);
    await expect(files.saveDocument("../escape", sprite("x"))).rejects.toThrow(
      "not a document id",
    );
  }));

test("a project's first tab from before tabs stays, even if only later tabs were saved", () =>
  withProject(async (directory) => {
    await mkdir(path.join(directory, ".motif"));
    await writeFile(
      path.join(directory, ".motif", "document.json"),
      JSON.stringify(document("hero")),
    );
    const files = createProjectFiles(directory);
    await files.saveDocument("D2", sprite("coin"));
    await files.saveTabs(["D1", "D2"], "D2");
    const saved = await files.loadWorkspace();
    expect(saved.documents.map((entry) => entry.document.name)).toEqual([
      "hero",
      "coin",
    ]);
  }));

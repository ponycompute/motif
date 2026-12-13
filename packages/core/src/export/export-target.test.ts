import { expect, test } from "bun:test";
import { revertPatches } from "../history/revert";
import { applyOps } from "../history/transaction";
import { deserializeSprite, serializeSprite } from "../serialize/sprite-json";
import { testSprite } from "../test-support";
import { exportFrames, validateExportTarget } from "./export-target";

test("validateExportTarget keeps only the fields the format uses", () => {
  const sprite = testSprite();
  expect(
    validateExportTarget(sprite, {
      format: "png",
      path: " assets\\hero.png ",
      scale: 1,
      tag: "ignored",
      columns: 3,
    }),
  ).toEqual({ format: "png", path: "assets/hero.png" });
});

test("an aseprite export is the whole sprite, so it keeps only its path", () => {
  const sprite = testSprite();
  for (const path of ["art/hero.aseprite", "art/hero.ASE"]) {
    const target = validateExportTarget(sprite, {
      format: "aseprite",
      path,
      scale: 4,
      tag: "no such tag",
      frame: "F9",
      columns: 2,
    });
    expect(target).toEqual({ format: "aseprite", path });
    expect(exportFrames(sprite, target)).toEqual(["F1"]);
  }
  expect(() =>
    validateExportTarget(sprite, { format: "aseprite", path: "art/hero.png" }),
  ).toThrow(
    'An aseprite export needs a path ending in .aseprite or .ase; got "art/hero.png".',
  );
});

test("validateExportTarget rejects paths that leave the project or have the wrong extension", () => {
  const sprite = testSprite();
  for (const path of ["/tmp/x.png", "../x.png", "a/../../x.png", "C:/x.png"]) {
    expect(() => validateExportTarget(sprite, { format: "png", path })).toThrow(
      "inside the project",
    );
  }
  expect(() =>
    validateExportTarget(sprite, { format: "gif", path: "a.png" }),
  ).toThrow(".gif");
  expect(() =>
    validateExportTarget(sprite, {
      format: "spritesheet",
      path: "a.png",
      tag: "walk",
    }),
  ).toThrow('No tag "walk"');
});

test("export targets are structure: undoable, replaced by path, and saved", () => {
  const sprite = testSprite();
  const patches = applyOps(sprite, [
    { type: "add_frame" },
    { type: "set_tag", name: "idle", fromFrame: "F1", toFrame: "F2" },
    {
      type: "set_export_target",
      target: { format: "gif", path: "out/idle.gif", tag: "idle" },
    },
    {
      type: "set_export_target",
      target: { format: "gif", path: "out/idle.gif", tag: "idle", scale: 4 },
    },
  ]);
  expect(sprite.exportTargets).toEqual([
    { format: "gif", path: "out/idle.gif", tag: "idle", scale: 4 },
  ]);
  expect(exportFrames(sprite, sprite.exportTargets[0])).toEqual(["F1", "F2"]);

  const reloaded = deserializeSprite(
    JSON.parse(JSON.stringify(serializeSprite(sprite))),
  );
  expect(reloaded.exportTargets).toEqual(sprite.exportTargets);

  revertPatches(sprite, patches);
  expect(sprite.exportTargets).toEqual([]);
});

test("remove_export_target removes by path and complains about unknown paths", () => {
  const sprite = testSprite();
  applyOps(sprite, [
    { type: "set_export_target", target: { format: "png", path: "a.png" } },
  ]);
  expect(() =>
    applyOps(sprite, [{ type: "remove_export_target", path: "b.png" }]),
  ).toThrow('no export target at "b.png"');
  applyOps(sprite, [{ type: "remove_export_target", path: "a.png" }]);
  expect(sprite.exportTargets).toEqual([]);
});

test("documents saved before export targets existed still load", () => {
  const json = serializeSprite(testSprite());
  delete json.exportTargets;
  expect(deserializeSprite(json).exportTargets).toEqual([]);
});

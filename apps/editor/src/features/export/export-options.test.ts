import { expect, test } from "bun:test";
import { renderExport } from "@motif/codecs";
import { applyOps, createSprite, type Sprite } from "@motif/core";
import { imageInfo } from "../open-file/png-size";
import {
  exportPixels,
  fileNameFor,
  initialChoices,
  pathForFormat,
  previewScale,
  targetFor,
} from "./export-options";

function walking(): Sprite {
  const sprite = createSprite({
    id: "s",
    name: "Lantern fox",
    width: 8,
    height: 4,
    palette: ["#ffcc00"],
  });
  applyOps(sprite, [
    { type: "add_frame" },
    { type: "add_frame" },
    { type: "set_tag", name: "walk", fromFrame: "F1", toFrame: "F2" },
  ]);
  return sprite;
}

test("the path follows the format", () => {
  expect(pathForFormat("art/fox.png", "gif")).toBe("art/fox.gif");
  expect(pathForFormat("art/fox.gif", "aseprite")).toBe("art/fox.aseprite");
  expect(pathForFormat("art/fox.ase", "aseprite")).toBe("art/fox.ase");
  expect(pathForFormat(" art/fox ", "png")).toBe("art/fox.png");
  expect(pathForFormat("fox.PNG", "spritesheet")).toBe("fox.PNG");
  expect(pathForFormat("fox.v2", "png")).toBe("fox.v2.png");
});

test("a sprite's name becomes a file name every system takes", () => {
  expect(fileNameFor("Lantern fox")).toBe("Lantern fox");
  expect(fileNameFor("a/b: c?.png")).toBe("a-b- c-");
  expect(fileNameFor("../..")).not.toContain("/");
  expect(fileNameFor("..")).toBe("sprite");
});

test("starts as a sheet of an animation, a PNG of one frame, or the last remembered export", () => {
  const sprite = walking();
  expect(initialChoices(sprite, "F2")).toMatchObject({
    format: "spritesheet",
    path: "Lantern fox.png",
    frame: "F2",
  });
  const still = createSprite({
    id: "s",
    name: "coin",
    width: 2,
    height: 2,
    palette: [],
  });
  expect(initialChoices(still, "F1").format).toBe("png");

  const target = {
    format: "spritesheet",
    path: "art/fox.png",
    scale: 3,
    tag: "walk",
    columns: 2,
    trim: true,
  } as const;
  applyOps(sprite, [{ type: "set_export_target", target }]);
  const again = targetFor(initialChoices(sprite, "F1"));
  expect(renderExport(sprite, again).target).toEqual(target);
});

test("only the fields of the format are exported", () => {
  const choices = {
    ...initialChoices(walking(), "F2"),
    tag: "walk",
    columns: 5,
  };
  expect(targetFor({ ...choices, format: "png" })).toEqual({
    format: "png",
    path: "Lantern fox.png",
    scale: 1,
    frame: "F2",
  });
  expect(targetFor({ ...choices, format: "aseprite" })).toEqual({
    format: "aseprite",
    path: "Lantern fox.aseprite",
  });
  // The number of columns stays in its field, unused, until the grid is chosen.
  expect(targetFor({ ...choices, arrange: "row" }).columns).toBeUndefined();
  expect(targetFor({ ...choices, arrange: "columns" }).columns).toBe(5);
});

test("counts the pixels an export draws, and previews a large one smaller", () => {
  const sprite = walking();
  const sheet = targetFor({ ...initialChoices(sprite, "F1"), scale: 2 });
  const size = imageInfo(renderExport(sprite, sheet).files[0].bytes);
  expect(exportPixels(sprite, sheet)).toBe(
    (size?.width ?? 0) * (size?.height ?? 0),
  );
  expect(exportPixels(sprite, { ...sheet, tag: "walk" })).toBe(16 * 8 * 2);
  expect(previewScale(sprite, sheet)).toBe(2);

  applyOps(sprite, [
    { type: "add_layer" },
    { type: "add_layer" },
    { type: "update_layer", layer: "L3", visible: false },
  ]);
  const split = { ...sheet, splitLayers: true };
  const splitSize = imageInfo(renderExport(sprite, split).files[0].bytes);
  expect(exportPixels(sprite, split)).toBe(
    (splitSize?.width ?? 0) * (splitSize?.height ?? 0),
  );

  const large = createSprite({
    id: "s",
    name: "big",
    width: 1024,
    height: 1024,
    palette: [],
  });
  expect(previewScale(large, { format: "png", path: "a.png", scale: 64 })).toBe(
    2,
  );
});

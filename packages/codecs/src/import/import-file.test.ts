import { expect, test } from "bun:test";
import { writeAseprite } from "../aseprite/test-writer";
import { encodePng } from "../png/encode";
import { importFile } from "./import-file";

const twoByOne = encodePng(
  Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 255]),
  2,
  1,
);

test("the importer is chosen by the file's extension, and the sprite is named after the file", () => {
  const still = importFile("art/Hero Idle.PNG", twoByOne).sprite;
  expect([still.name, still.width, still.frames.length]).toEqual([
    "Hero Idle",
    2,
    1,
  ]);

  const sheet = importFile("art\\hero.png", twoByOne, {
    frameWidth: 1,
    frameHeight: 1,
  }).sprite;
  expect([sheet.name, sheet.width, sheet.frames.length]).toEqual([
    "hero",
    1,
    2,
  ]);

  const aseprite = writeAseprite({
    width: 1,
    height: 1,
    depth: 32,
    frameDurations: [100],
    layers: [{ name: "Layer" }],
  });
  expect(importFile("slime.aseprite", aseprite).sprite.name).toBe("slime");
  expect(importFile("slime.ase", aseprite).sprite.name).toBe("slime");
});

test("other files are refused with the kinds Motif opens", () => {
  expect(() => importFile("notes.txt", twoByOne)).toThrow(
    'Motif opens .aseprite, .ase, .pxo, .png and .gif files; "notes.txt" is none of those.',
  );
  expect(() =>
    importFile("hero.aseprite", twoByOne, { frameWidth: 1, frameHeight: 1 }),
  ).toThrow(
    'Only a PNG can be cut into frames as a sprite sheet; "hero.aseprite" is not a PNG.',
  );
});

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { celKey, flattenFrame } from "@motif/core";
import { encodePng } from "./encode";
import { importPng } from "./import";

const FIXTURES = join(import.meta.dir, "../../test-fixtures/png");
const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(join(FIXTURES, name)));
const expected: Record<string, string> = JSON.parse(
  readFileSync(join(FIXTURES, "expected.json"), "utf8"),
);
const options = { id: "sprite", name: "hero" };

test("a PNG becomes a sprite of one layer and one frame showing the same picture", () => {
  const { sprite, warnings } = importPng(fixture("rgba8.png"), options);
  expect(warnings).toEqual([]);
  expect([sprite.name, sprite.width, sprite.height]).toEqual(["hero", 9, 5]);
  expect(sprite.layers.map((layer) => layer.name)).toEqual(["Layer 1"]);
  expect(sprite.frames).toEqual([{ id: "F1", durationMs: 100 }]);

  // Fully transparent pixels keep no colour; everything else is exact.
  const picture = Buffer.from(expected["rgba8.png"], "hex");
  for (let offset = 0; offset < picture.length; offset += 4) {
    if (picture[offset + 3] === 0) {
      picture.fill(0, offset, offset + 4);
    }
  }
  expect([...flattenFrame(sprite, "F1")]).toEqual([...picture]);
});

test("an indexed PNG keeps its palette order, without padding or see-through entries", () => {
  const { sprite, warnings } = importPng(fixture("palette8.png"), options);
  expect(warnings).toEqual([]);
  // The file's colour 0 is fully transparent, so it becomes Motif's transparent index 0 and
  // colours 1 to 6 keep their numbers. Pillow's 249 entries of padding are gone.
  expect(sprite.palette.colors).toEqual([
    "#00000000",
    "#28e111",
    "#50c322",
    "#78a53380",
    "#a08744",
    "#c86955",
    "#f04b66",
  ]);
  const cel = sprite.cels.get(celKey({ layer: "L1", frame: "F1" }));
  expect([...(cel?.pixels ?? [])]).toEqual(
    Array.from(
      { length: 9 * 5 },
      (_, index) => ((index % 9) + Math.floor(index / 9) * 2) % 7,
    ),
  );
});

test("what cannot be kept is said in plain words", () => {
  expect(importPng(fixture("gray16.png"), options).warnings).toEqual([
    "The image stores 16 bits per channel; Motif colours have 8, so the finer shades were rounded.",
  ]);
  expect(importPng(fixture("rgba16.png"), options).warnings).toEqual([]);
  expect(importPng(fixture("animated.png"), options).warnings).toEqual([
    "This is an animated PNG; only its still image was imported, not its frames.",
  ]);
});

test("a blank PNG opens as an empty sprite", () => {
  const { sprite } = importPng(
    encodePng(new Uint8Array(3 * 2 * 4), 3, 2),
    options,
  );
  expect([sprite.width, sprite.height]).toEqual([3, 2]);
  expect([...flattenFrame(sprite, "F1")]).toEqual(new Array(24).fill(0));
});

test("a PNG larger than a sprite can be points at opening it as a sheet", () => {
  const wide = encodePng(new Uint8Array(1025 * 4), 1025, 1);
  expect(() => importPng(wide, options)).toThrow(
    "This PNG is 1025x1 pixels; Motif sprites can be at most 1024x1024. If it is a sprite sheet, open it as one by giving the size of a frame.",
  );
});

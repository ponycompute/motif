import { expect, test } from "bun:test";
import {
  applyOps,
  colorModeOps,
  createSprite,
  packHex,
  type Sprite,
} from "@motif/core";
import { pixelSource, pixelsForSprite } from "./copied-pixels";

function sprite(id: string, palette: string[]): Sprite {
  return createSprite({ id, name: id, width: 2, height: 1, palette });
}

const copied = Uint8Array.from([0, 1, 2]);

test("pixels pasted in another document keep their colours, not their palette places", () => {
  const from = sprite("a", ["#ff0000", "#0000ff"]);
  const to = sprite("b", ["#0000ff", "#00ff00", "#ff0000"]);
  expect([...pixelsForSprite(copied, pixelSource(from), to)]).toEqual([
    0, 3, 1,
  ]);
});

test("within one document they keep their palette places, even after a recolour", () => {
  const document = sprite("a", ["#ff0000", "#0000ff"]);
  const source = pixelSource(document);
  applyOps(document, [{ type: "set_palette", colors: ["#00ff00", "#ffffff"] }]);
  expect([...pixelsForSprite(copied, source, document)]).toEqual([0, 1, 2]);
});

test("a place the palette no longer has becomes the nearest colour left", () => {
  const document = sprite("a", ["#ff0000", "#0000ff"]);
  const source = pixelSource(document);
  applyOps(document, [{ type: "set_palette", colors: ["#ee0000"] }]);
  const pasted = pixelsForSprite(copied, source, document);
  expect(pasted.every((index) => index < 2)).toBe(true);
  expect(pasted[1]).toBe(1);
});

test("they follow the document into another colour mode", () => {
  const document = sprite("a", ["#ff0000", "#0000ff"]);
  const source = pixelSource(document);
  applyOps(document, colorModeOps(document, "rgb"));
  expect([...pixelsForSprite(copied, source, document)]).toEqual([
    0,
    packHex("#ff0000"),
    packHex("#0000ff"),
  ]);
});

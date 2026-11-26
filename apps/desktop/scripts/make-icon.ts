/**
 * Draws the app icon with Motif's own engine: a slime on a dark tile, 32x32, enlarged to
 * 1024x1024 without smoothing. Writes build-resources/icon.png, which electron-builder turns
 * into the macOS icon. Run it again after changing the drawing.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { encodePng, scaleNearest } from "@motif/codecs";
import { applyOps, createSprite, decodeRows, flattenFrame } from "@motif/core";

// 1 tile, 2 tile edge, 3 outline, 4 body, 5 light, 6 shine, 7 eye, 8 shadow
const PALETTE = [
  "#1d1f27",
  "#2b2e3a",
  "#173a22",
  "#46b04a",
  "#8fe06a",
  "#f4ffe8",
  "#0e1116",
  "#2f7d32",
];

const ROWS = [
  "................................",
  "................................",
  "....222222222222222222222222....",
  "...21111111111111111111111112...",
  "..2111111111111111111111111112..",
  "..2111111111111111111111111112..",
  "..2111111111111111111111111112..",
  "..2111111111111111111111111112..",
  "..2111111111111111111111111112..",
  "..2111111111133333311111111112..",
  "..2111111113344444433111111112..",
  "..2111111134455444444311111112..",
  "..2111111344566544444431111112..",
  "..2111113444556544444443111112..",
  "..2111113444455444444443111112..",
  "..2111134444444444444444311112..",
  "..2111134447744447744444311112..",
  "..2111134447744447744444311112..",
  "..2111134444444444444444311112..",
  "..2111134444444444444484311112..",
  "..2111134444444444444884311112..",
  "..2111134888444444448884311112..",
  "..2111113888888888888883111112..",
  "..2111111333333333333331111112..",
  "..2111111111111111111111111112..",
  "..2111111111111111111111111112..",
  "..2111111111111111111111111112..",
  "..2111111111111111111111111112..",
  "...21111111111111111111111112...",
  "....222222222222222222222222....",
  "................................",
  "................................",
];

const sprite = createSprite({
  id: "icon",
  name: "icon",
  width: 32,
  height: 32,
  palette: PALETTE,
});
applyOps(sprite, [
  {
    type: "paint_grid",
    target: { layer: "L1", frame: "F1" },
    at: { x: 0, y: 0 },
    grid: decodeRows(ROWS, "compact"),
  },
]);
const scale = 32;
const png = encodePng(
  scaleNearest(flattenFrame(sprite, "F1"), 32, 32, scale),
  32 * scale,
  32 * scale,
);
const output = path.resolve(import.meta.dir, "../build-resources/icon.png");
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, png);
console.log(`Wrote ${output}`);

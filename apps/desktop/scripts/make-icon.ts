/**
 * Draws the app icon with Motif's own engine: the Motif mark from the editor's top bar on a
 * dark tile, 32x32, enlarged to 1024x1024 without smoothing. Writes build-resources/icon.png,
 * which electron-builder turns into the macOS icon. Run it again after changing the drawing.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { encodePng, scaleNearest } from "@motif/codecs";
import { applyOps, createSprite, decodeRows, flattenFrame } from "@motif/core";

// 1 tile, 2 tile edge, then the mark's colours as the editor defines them in styles.css:
// 3 --agent, 4 --accent, 5 --human.
const PALETTE = ["#1d1f27", "#2b2e3a", "#c58bff", "#7c9cff", "#5fd4a0"];

/** A rounded tile with an edge, leaving the margin macOS icons have. */
const TILE = [
  "................................",
  "................................",
  "....222222222222222222222222....",
  "...21111111111111111111111112...",
  ...Array.from({ length: 24 }, () => "..2111111111111111111111111112.."),
  "...21111111111111111111111112...",
  "....222222222222222222222222....",
  "................................",
  "................................",
];

/**
 * The mark, in its own 16x16 units: a purple block top left, a blue one bottom right, and two
 * small green ones where they meet. Kept in step with .logo in the editor's styles.css.
 */
const MARK = [
  { x: 0, y: 0, width: 8, height: 8, color: 3 },
  { x: 8, y: 8, width: 8, height: 8, color: 4 },
  { x: 8, y: 0, width: 4, height: 4, color: 5 },
  { x: 4, y: 12, width: 4, height: 4, color: 5 },
];
const MARK_ORIGIN = { x: 8, y: 8 };

const sprite = createSprite({
  id: "icon",
  name: "icon",
  width: 32,
  height: 32,
  palette: PALETTE,
});
const target = { layer: "L1", frame: "F1" };
applyOps(sprite, [
  {
    type: "paint_grid",
    target,
    at: { x: 0, y: 0 },
    grid: decodeRows(TILE, "compact"),
  },
  ...MARK.map(({ color, ...rect }) => ({
    type: "rect" as const,
    target,
    rect: { ...rect, x: rect.x + MARK_ORIGIN.x, y: rect.y + MARK_ORIGIN.y },
    color,
    filled: true,
  })),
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

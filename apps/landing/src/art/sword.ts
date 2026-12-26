import { createSprite, decodeRows, type PixelGrid } from "@motif/core";

/** A 16×16 sword for the rotation demo. */
const ROWS = [
  ".............111",
  "............1231",
  "...........12321",
  "..........12321.",
  ".........12321..",
  "........12321...",
  ".......12321....",
  "......12321.....",
  ".11..12321......",
  ".151.1321.......",
  "..151121........",
  "...1551.........",
  "..161151........",
  ".161..151.......",
  "1761...11.......",
  "111.............",
];

export const SWORD_PALETTE = [
  "#1d1f3a",
  "#8fa3c8",
  "#eef4ff",
  "#5a6b96",
  "#f0b541",
  "#96593a",
  "#d0684a",
];

export const swordGrid = (): PixelGrid => decodeRows(ROWS, "compact");

/** The palette with its transparent colour first, as sprites store it. */
export const swordColors = (): string[] =>
  createSprite({
    id: "sword",
    name: "Sword",
    width: 16,
    height: 16,
    palette: SWORD_PALETTE,
  }).palette.colors;

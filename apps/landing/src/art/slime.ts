/**
 * The slime the page's demos draw, as the text grid an agent sends to Motif's paint_grid:
 * "." is transparent and digits are palette indices. Built from rows, so every stage of the
 * drawing and every idle frame comes from one shape.
 */

export const SLIME_SIZE = 32;

// 1 outline, 2 body, 3 light, 4 shine, 5 dark, 6 eye, 7 ground shadow
export const SLIME_PALETTE = [
  "#1f3b2b",
  "#4cb85a",
  "#8ede76",
  "#effde4",
  "#2e8a44",
  "#14181f",
  "#0000002e",
];

/** The finished body, top row first: where each row starts, and its pixels. */
const BODY: [number, string][] = [
  [12, "11111111"],
  [10, "112222222211"],
  [9, "12223322222221"],
  [8, "1223443222222221"],
  [7, "122344322222222221"],
  [7, "122333222222222221"],
  [6, "12222222222222222221"],
  [6, "12222662222226622221"],
  [6, "12222662222226622221"],
  [6, "12222222222222222221"],
  [6, "12222222222222222251"],
  [6, "12222222222222222551"],
  [6, "12522222222222225551"],
  [7, "125555555555555551"],
  [8, "1111111111111111"],
];
const BODY_TOP = 9;
const SHADOW_ROW = 24;
const SHADOW = [7, 18] as const;
/** The bigger eyes: body rows and canvas columns, with a catch-light on the top row. */
const BIG_EYES = { rows: [5, 6, 7, 8], columns: [11, 12, 19, 20] };

/** The steps an agent takes to draw it, in order. */
export const SLIME_STAGES = [
  { id: "outline", label: "Block in the silhouette" },
  { id: "body", label: "Body and shading" },
  { id: "details", label: "Eyes and shine" },
  { id: "eyes", label: "Bigger eyes" },
  { id: "shadow", label: "Ground shadow" },
] as const;

export type SlimeStage = (typeof SLIME_STAGES)[number]["id"];

const order = (stage: SlimeStage): number =>
  SLIME_STAGES.findIndex((each) => each.id === stage);

/** Which parts of the slime are drawn; each stage of the story adds one. */
export interface SlimeParts {
  fill: boolean;
  details: boolean;
  bigEyes: boolean;
  shadow: boolean;
}

/** The slime at one stage of the drawing, lifted `bob` pixels for the idle animation. */
export function slimeRows(stage: SlimeStage, bob = 0): string[] {
  const step = order(stage);
  return slimePartsRows(
    {
      fill: step >= order("body"),
      details: step >= order("details"),
      bigEyes: step >= order("eyes"),
      shadow: step >= order("shadow"),
    },
    bob,
  );
}

/** The slime with any combination of its parts, lifted `bob` pixels. */
export function slimePartsRows(parts: SlimeParts, bob = 0): string[] {
  const grid = Array.from({ length: SLIME_SIZE }, () =>
    Array.from({ length: SLIME_SIZE }, () => "."),
  );
  BODY.forEach(([start, pixels], row) => {
    const y = BODY_TOP + row - bob;
    [...pixels].forEach((pixel, offset) => {
      let value = pixel;
      if (!parts.fill && value !== "1") {
        value = ".";
      } else if (!parts.details && "346".includes(value)) {
        value = "2";
      }
      grid[y][start + offset] = value;
    });
  });
  if (parts.bigEyes) {
    for (const row of BIG_EYES.rows) {
      for (const x of BIG_EYES.columns) {
        grid[BODY_TOP + row - bob][x] = "6";
      }
    }
    const top = BODY_TOP + BIG_EYES.rows[0] - bob;
    grid[top][BIG_EYES.columns[0]] = "4";
    grid[top][BIG_EYES.columns[2]] = "4";
  }
  if (parts.shadow) {
    const [start, width] = SHADOW;
    for (let x = start + bob; x < start + width - bob; x++) {
      grid[SHADOW_ROW][x] = "7";
    }
  }
  return grid.map((row) => row.join(""));
}

/** Lifts for the four idle frames. */
export const IDLE_BOB = [0, 1, 2, 1];
export const IDLE_FRAME_MS = 160;

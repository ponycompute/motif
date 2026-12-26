import { bayer } from "@motif/editor/ink";
import { SLIME_SIZE, slimeRows } from "./slime";

/**
 * The landscape behind the live editor, drawn pixel by pixel at whatever width the window
 * has. The sky starts out transparent and thickens through an ordered dither, so it grows
 * out of the page's own background.
 */

type Rgb = readonly [number, number, number];

const rgb = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

interface SceneColors {
  /** From the top down; the first fades in from nothing. */
  sky: Rgb[];
  cloud: [Rgb, Rgb];
  farHill: [Rgb, Rgb];
  nearHill: [Rgb, Rgb];
  leaves: [Rgb, Rgb, Rgb];
  trunk: Rgb;
  grass: [Rgb, Rgb, Rgb];
  soil: [Rgb, Rgb, Rgb];
  stars: boolean;
}

const DAY: SceneColors = {
  sky: ["#cde8fb", "#a4d3f6", "#7dbcf0", "#a4d3f6", "#fbe6c0"].map(rgb),
  cloud: [rgb("#ffffff"), rgb("#d9ecfa")],
  farHill: [rgb("#8fc7c9"), rgb("#74b3bb")],
  nearHill: [rgb("#6fbf73"), rgb("#4fa565")],
  leaves: [rgb("#8ede76"), rgb("#4cb85a"), rgb("#2e8a44")],
  trunk: rgb("#6b4430"),
  grass: [rgb("#8ede76"), rgb("#4cb85a"), rgb("#2e8a44")],
  soil: [rgb("#b87a4b"), rgb("#96593a"), rgb("#6b4430")],
  stars: false,
};

const NIGHT: SceneColors = {
  sky: ["#1d1f3a", "#262650", "#35306b", "#553d86", "#a05c8c"].map(rgb),
  cloud: [rgb("#5a4f94"), rgb("#443c7c")],
  farHill: [rgb("#3b3a72"), rgb("#302f60")],
  nearHill: [rgb("#23506a"), rgb("#1c3f58")],
  leaves: [rgb("#3f8f78"), rgb("#2a6b62"), rgb("#1c4a4c")],
  trunk: rgb("#2e2038"),
  grass: [rgb("#4aa27c"), rgb("#2f7a66"), rgb("#205451")],
  soil: [rgb("#5a3f5c"), rgb("#432f4b"), rgb("#2e2038")],
  stars: true,
};

export const GROUND_HEIGHT = 22;

/** A deterministic pseudo-random sequence, so the scene is the same on every visit. */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function drawScene(
  width: number,
  height: number,
  night: boolean,
): ImageData {
  const image = new ImageData(width, height);
  const colors = night ? NIGHT : DAY;
  const put = (x: number, y: number, [r, g, b]: Rgb): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) {
      return;
    }
    image.data.set([r, g, b, 255], (y * width + x) * 4);
  };
  /** A shape made of overlapping discs, shaded by how low in its disc a pixel sits. */
  const blob = (
    discs: [number, number, number][],
    shades: readonly Rgb[],
    floor = height,
  ): void => {
    for (const [cx, cy, radius] of discs) {
      for (let y = Math.floor(cy - radius); y <= cy + radius; y++) {
        for (let x = Math.floor(cx - radius); x <= cx + radius; x++) {
          if (y > floor || (x - cx) ** 2 + (y - cy) ** 2 > radius * radius) {
            continue;
          }
          const depth = (y - cy + (x - cx) * 0.5 + radius) / (radius * 2.2);
          const step = depth * shades.length + (bayer(x, y) - 8) / 20;
          put(x, y, shades[Math.max(0, Math.min(shades.length - 1, step | 0))]);
        }
      }
    }
  };

  const ground = height - GROUND_HEIGHT;
  const skyTop = Math.min(48, Math.round(height * 0.2));
  for (let y = 0; y < ground; y++) {
    for (let x = 0; x < width; x++) {
      const threshold = (bayer(x, y) + 0.5) / 16;
      if (y < skyTop) {
        if (y / skyTop > threshold) {
          put(x, y, colors.sky[0]);
        }
        continue;
      }
      const position =
        ((y - skyTop) / (ground - skyTop)) * (colors.sky.length - 1);
      const base = Math.floor(position);
      const step = position - base > threshold ? 1 : 0;
      put(x, y, colors.sky[Math.min(colors.sky.length - 1, base + step)]);
    }
  }

  const next = random(11);
  if (colors.stars) {
    for (let count = 0; count < width / 4; count++) {
      const x = Math.floor(next() * width);
      const y = Math.floor(skyTop * 0.5 + next() * (ground - skyTop) * 0.6);
      put(x, y, [236, 232, 255]);
      if (next() < 0.15) {
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          put(x + dx, y + dy, [150, 140, 210]);
        }
      }
    }
  }
  // Clouds keep to the sides, where the editor's window does not cover them.
  for (let count = 0; count < Math.max(6, width / 36); count++) {
    const side = count % 2 === 0 ? next() * 0.16 : 1 - next() * 0.16;
    const x = Math.round(side * width);
    const y = Math.round(skyTop + 8 + next() * (ground - skyTop) * 0.62);
    const size = 4 + next() * 4;
    blob(
      [
        [x - size * 1.5, y, size * 0.75],
        [x + size * 1.6, y, size * 0.7],
        [x, y - size * 0.4, size],
        [x + size * 0.8, y - 1, size * 0.8],
      ],
      colors.cloud,
      y + 2,
    );
  }

  const ridge = (
    base: number,
    size: number,
    phase: number,
    [light, dark]: [Rgb, Rgb],
  ): void => {
    for (let x = 0; x < width; x++) {
      const top = Math.round(
        base -
          size * Math.sin(x / 31 + phase) -
          size * 0.5 * Math.sin(x / 13 + phase * 2),
      );
      for (let y = top; y < ground; y++) {
        const lit = (y - top) / 26 < (bayer(x, y) + 0.5) / 16;
        put(x, y, lit ? light : dark);
      }
    }
  };
  ridge(ground - 34, 9, 0.8, colors.farHill);
  ridge(ground - 14, 6, 2.6, colors.nearHill);

  for (let x = 9; x < width; x += 17 + Math.floor(next() * 40)) {
    const size = 5 + next() * 4;
    const crown = ground - size * 2.1;
    for (let y = Math.round(crown); y < ground; y++) {
      put(x, y, colors.trunk);
      put(x + 1, y, colors.trunk);
    }
    blob(
      [
        [x - size * 0.5, crown + 2, size * 0.8],
        [x + size * 0.7, crown + 2, size * 0.8],
        [x + 0.5, crown - size * 0.4, size],
      ],
      colors.leaves,
    );
  }

  for (let x = 0; x < width; x++) {
    const blade = [2, 1, 1, 2, 3, 2, 1, 2][x % 8];
    for (let y = ground; y < height; y++) {
      const depth = y - ground;
      if (depth === 0) {
        put(x, y, colors.grass[0]);
      } else if (depth < 3 + blade) {
        put(x, y, colors.grass[depth < 3 ? 1 : 2]);
      } else {
        // Pebbles where the pattern of two uneven steps meets, darker further down.
        const pebble = (x * 5 + depth * 11) % 37 === 0;
        const deep = (depth - 6) / 22 > (bayer(x, y) + 0.5) / 16;
        put(x, y, colors.soil[pebble ? 0 : deep ? 2 : 1]);
      }
    }
  }
  return image;
}

export interface SceneSlime {
  /** Centre, as a share of the scene's width. */
  at: number;
  /** Outline, body, light, shine, dark, eye. */
  colors: string[];
  /** Where in the hop it starts, so they do not move together. */
  phase: number;
}

export const SCENE_SLIMES: SceneSlime[] = [
  {
    at: 0.13,
    colors: ["#1f3b2b", "#4cb85a", "#8ede76", "#effde4", "#2e8a44", "#14181f"],
    phase: 0,
  },
  {
    at: 0.5,
    colors: ["#3b1f4d", "#a866e0", "#d3a4f7", "#fbf0ff", "#7a35c4", "#14181f"],
    phase: 3,
  },
  {
    at: 0.84,
    colors: ["#5a2a18", "#f0913c", "#fbc46a", "#fff4d6", "#c8622a", "#14181f"],
    phase: 5,
  },
];

/** How far off the ground each step of a hop is. */
export const HOP = [0, 0, 0, 2, 5, 7, 7, 5, 2, 0, 0, 0];

/** The row of the slime's grid its feet are on. */
const FEET = 23;

export function drawSlime(
  context: CanvasRenderingContext2D,
  slime: SceneSlime,
  centre: number,
  ground: number,
  lift: number,
): void {
  const left = Math.round(centre - SLIME_SIZE / 2);
  slimeRows("eyes").forEach((row, y) => {
    [...row].forEach((cell, x) => {
      const color = slime.colors[Number(cell) - 1];
      if (cell !== "." && color) {
        context.fillStyle = color;
        context.fillRect(left + x, ground - FEET - lift + y - 1, 1, 1);
      }
    });
  });
}

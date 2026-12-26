/** The 8×8 ground tiles the demos build levels from. Digits are positions in the colours. */
export const TILE_SIZE = 8;

// 1 light grass, 2 grass, 3 dark grass, 4 soil, 5 dark soil, 6 pebble
export const GROUND_COLORS = [
  "#8ede76",
  "#4cb85a",
  "#2e8a44",
  "#96593a",
  "#6b4430",
  "#b87a4b",
];

export const GROUND_TILES = [
  [
    "11111111",
    "22222222",
    "23222322",
    "43223432",
    "44334443",
    "44444644",
    "46444444",
    "55555555",
  ],
  [
    "11111111",
    "22222222",
    "22322223",
    "32343234",
    "44444344",
    "44644444",
    "44444464",
    "55555555",
  ],
  [
    "11111111",
    "22222222",
    "22232222",
    "23343223",
    "34444334",
    "44444444",
    "44464444",
    "55555555",
  ],
];

/** Solid soil, for below the grass. */
export const SOIL_TILE = [
  "44444445",
  "46444445",
  "44444445",
  "55555555",
  "44454444",
  "44454464",
  "44454444",
  "55555555",
];

/** 3x5 digits, one string of 15 cells per glyph, row-major. */
const DIGITS = [
  "111101101101111",
  "010110010010111",
  "111001111100111",
  "111001111001111",
  "101101111001001",
  "111100111001111",
  "111100111101111",
  "111001001001001",
  "111101111101111",
  "111101111001111",
];

/** The few letters labels need, such as "F" in frame ids. */
const LETTERS: Record<string, string> = {
  F: "111100110100100",
  L: "100100100100111",
};

export const GLYPH_WIDTH = 3;
export const GLYPH_HEIGHT = 5;

/** Calls `plot` for each lit cell of `text` (digits, "F" and "L"), in glyph cells with a 1-cell gap. */
export function plotDigits(
  text: string,
  plot: (cellX: number, cellY: number) => void,
): void {
  [...text].forEach((character, position) => {
    const glyph = LETTERS[character] ?? DIGITS[Number(character)];
    if (!glyph) {
      return;
    }
    for (let cell = 0; cell < glyph.length; cell++) {
      if (glyph[cell] === "1") {
        plot(
          position * (GLYPH_WIDTH + 1) + (cell % GLYPH_WIDTH),
          Math.floor(cell / GLYPH_WIDTH),
        );
      }
    }
  });
}

export function digitsWidth(digitCount: number): number {
  return digitCount * (GLYPH_WIDTH + 1) - 1;
}

import { MotifError } from "../errors";
import type { PixelGrid } from "../ops/op";
import {
  COMPACT_ALPHABET,
  type TextGridMode,
  WIDE_TRANSPARENT,
} from "./alphabet";

const WIDE_CELL = /^[0-9a-f]{2}$/i;

function decodeRow(
  row: string,
  rowNumber: number,
  mode: TextGridMode,
): number[] {
  if (mode === "compact") {
    // Spaces are allowed between cells so "1 2 ." and "12." mean the same row.
    return [...row.replace(/\s+/g, "")].map((character) => {
      const color = COMPACT_ALPHABET.indexOf(character);
      if (color < 0) {
        throw new MotifError(
          "invalid_grid",
          `Row ${rowNumber}: "${character}" is not a grid character. Use "." for transparent, 1-9, a-z, A-Z.`,
        );
      }
      return color;
    });
  }
  return row
    .trim()
    .split(/\s+/)
    .filter((cell) => cell.length > 0)
    .map((cell) => {
      if (cell === WIDE_TRANSPARENT) {
        return 0;
      }
      if (!WIDE_CELL.test(cell)) {
        throw new MotifError(
          "invalid_grid",
          `Row ${rowNumber}: "${cell}" is not a grid cell. Use ".." for transparent or two hex digits.`,
        );
      }
      return Number.parseInt(cell, 16);
    });
}

/**
 * Parses bare rows (no legend, ruler or row numbers) into a grid. Rows may be given as an
 * array or as one newline-separated string. Row numbers in errors are 0-based.
 */
export function decodeRows(
  rows: string | readonly string[],
  mode: TextGridMode,
): PixelGrid {
  const lines = (typeof rows === "string" ? rows.split("\n") : [...rows]).map(
    (line) => line.replace(/\r$/, ""),
  );
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") {
    lines.pop();
  }
  if (lines.length === 0) {
    throw new MotifError("invalid_grid", "The grid has no rows.");
  }
  const decoded = lines.map((line, index) => decodeRow(line, index, mode));
  const width = decoded[0].length;
  if (width === 0) {
    throw new MotifError("invalid_grid", "Row 0 is empty.");
  }
  const pixels = new Uint8Array(width * decoded.length);
  decoded.forEach((cells, rowNumber) => {
    if (cells.length !== width) {
      throw new MotifError(
        "invalid_grid",
        `Row ${rowNumber} has ${cells.length} cells but row 0 has ${width}. Every row must be the same width.`,
      );
    }
    pixels.set(cells, rowNumber * width);
  });
  return { width, height: decoded.length, pixels };
}

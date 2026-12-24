import { MotifError } from "../errors";
import { parseHexColor } from "./color";

/**
 * Palette files: GIMP .gpl, JASC/Paint Shop Pro .pal, and .hex (one "rrggbb" per line, as
 * Lospec serves them). Colours are "#rrggbb" or "#rrggbbaa"; transparent index 0 is never
 * part of a file.
 */
export type PaletteFileFormat = "gpl" | "pal" | "hex";

export const PALETTE_FILE_EXTENSIONS: Record<PaletteFileFormat, string> = {
  gpl: ".gpl",
  pal: ".pal",
  hex: ".hex",
};

const byte = (value: string, line: string): number => {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > 255) {
    throw new MotifError(
      "invalid_argument",
      `"${line.trim()}" is not a colour: each channel is a number from 0 to 255.`,
    );
  }
  return number;
};

const hex2 = (value: number): string => value.toString(16).padStart(2, "0");

function rgbHex(r: number, g: number, b: number): string {
  return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
}

function parseGpl(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (!lines[0]?.trim().startsWith("GIMP Palette")) {
    throw new MotifError(
      "invalid_argument",
      'A .gpl file starts with "GIMP Palette".',
    );
  }
  let hasAlpha = false;
  const colors: string[] = [];
  for (const line of lines.slice(1)) {
    const trimmed = line.trim();
    if (
      trimmed === "" ||
      trimmed.startsWith("#") ||
      /^(Name|Columns):/i.test(trimmed)
    ) {
      continue;
    }
    // Aseprite marks a palette with see-through colours this way: alpha follows blue.
    if (/^Channels:/i.test(trimmed)) {
      hasAlpha = /RGBA/i.test(trimmed);
      continue;
    }
    const [r, g, b, a] = trimmed.split(/\s+/);
    const color = rgbHex(byte(r, line), byte(g, line), byte(b, line));
    const alpha = hasAlpha ? byte(a, line) : 255;
    colors.push(alpha === 255 ? color : `${color}${hex2(alpha)}`);
  }
  return colors;
}

function parsePal(text: string): string[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  if (lines[0] !== "JASC-PAL") {
    throw new MotifError(
      "invalid_argument",
      'A .pal file starts with "JASC-PAL". Binary RIFF palettes are not supported.',
    );
  }
  const count = Number(lines[2]);
  const colors: string[] = [];
  for (const line of lines.slice(3)) {
    if (line === "") {
      continue;
    }
    const [r, g, b, a] = line.split(/\s+/);
    const color = rgbHex(byte(r, line), byte(g, line), byte(b, line));
    colors.push(a === undefined ? color : `${color}${hex2(byte(a, line))}`);
  }
  return Number.isInteger(count) && count < colors.length
    ? colors.slice(0, count)
    : colors;
}

function parseHex(text: string): string[] {
  const colors: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim().replace(/^#/, "");
    if (trimmed === "") {
      continue;
    }
    if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) {
      throw new MotifError(
        "invalid_argument",
        `"${line.trim()}" is not a colour: a .hex file has one rrggbb per line.`,
      );
    }
    colors.push(`#${trimmed.toLowerCase()}`);
  }
  return colors;
}

/** The format a file name's extension names, if it is a palette file. */
export function paletteFormatOf(fileName: string): PaletteFileFormat | null {
  const lower = fileName.toLowerCase();
  for (const [format, extension] of Object.entries(PALETTE_FILE_EXTENSIONS)) {
    if (lower.endsWith(extension)) {
      return format as PaletteFileFormat;
    }
  }
  return null;
}

/** Reads a palette file's colours, in order. Duplicate colours are kept: they are separate slots. */
export function parsePaletteFile(
  text: string,
  format: PaletteFileFormat,
): string[] {
  const colors =
    format === "gpl"
      ? parseGpl(text)
      : format === "pal"
        ? parsePal(text)
        : parseHex(text);
  if (colors.length === 0) {
    throw new MotifError(
      "invalid_argument",
      "The palette file has no colours.",
    );
  }
  return colors;
}

/** Writes colours (without transparent index 0) as a palette file. */
export function formatPaletteFile(
  colors: readonly string[],
  format: PaletteFileFormat,
  name = "Motif palette",
): string {
  const channels = colors.map(parseHexColor);
  switch (format) {
    case "gpl":
      return [
        "GIMP Palette",
        `Name: ${name.replace(/[\r\n]/g, " ")}`,
        "Columns: 8",
        "#",
        ...channels.map(
          ({ r, g, b }, index) =>
            `${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\tColor ${index + 1}`,
        ),
        "",
      ].join("\n");
    case "pal":
      return [
        "JASC-PAL",
        "0100",
        String(channels.length),
        ...channels.map(({ r, g, b, a }) =>
          a === 255 ? `${r} ${g} ${b}` : `${r} ${g} ${b} ${a}`,
        ),
        "",
      ].join("\r\n");
    case "hex":
      return `${channels
        .map(
          ({ r, g, b, a }) =>
            `${hex2(r)}${hex2(g)}${hex2(b)}${a === 255 ? "" : hex2(a)}`,
        )
        .join("\n")}\n`;
  }
}

/** Built-in palettes to start from. All are generated or Motif's own picks. */
export interface PalettePreset {
  name: string;
  colors: string[];
}

function grayRamp(steps: number): string[] {
  return Array.from({ length: steps }, (_, index) => {
    const value = Math.round((index * 255) / (steps - 1));
    return rgbHex(value, value, value);
  });
}

function cube(levels: number): string[] {
  const colors: string[] = [];
  for (let r = 0; r < levels; r++) {
    for (let g = 0; g < levels; g++) {
      for (let b = 0; b < levels; b++) {
        const scale = (value: number) =>
          Math.round((value * 255) / (levels - 1));
        colors.push(rgbHex(scale(r), scale(g), scale(b)));
      }
    }
  }
  return colors;
}

export const PALETTE_PRESETS: readonly PalettePreset[] = [
  { name: "1-bit", colors: ["#000000", "#ffffff"] },
  { name: "Grayscale 4", colors: grayRamp(4) },
  { name: "Grayscale 8", colors: grayRamp(8) },
  { name: "Grayscale 16", colors: grayRamp(16) },
  { name: "Grayscale 32", colors: grayRamp(32) },
  {
    name: "Handheld green 4",
    colors: ["#1f3b24", "#3f6b3a", "#8fb04f", "#d7e8a0"],
  },
  {
    name: "Warm 8",
    colors: [
      "#1d1624",
      "#4b2c3a",
      "#8c3f3a",
      "#d0684a",
      "#eea65a",
      "#f6dc8c",
      "#7a8a5a",
      "#f8f4e8",
    ],
  },
  { name: "RGB 27 (3 levels)", colors: cube(3) },
  { name: "RGB 64 (4 levels)", colors: cube(4) },
  { name: "RGB 216 (6 levels)", colors: cube(6) },
];

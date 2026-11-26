import { MotifError } from "../errors";

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const HEX_COLOR = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/;

/** Returns the colour as lowercase "#rrggbb" or "#rrggbbaa". */
export function normalizeHexColor(color: string): string {
  const normalized = color.trim().toLowerCase();
  if (!HEX_COLOR.test(normalized)) {
    throw new MotifError(
      "invalid_color",
      `"${color}" is not a colour. Use "#rrggbb" or "#rrggbbaa".`,
    );
  }
  return normalized;
}

export function parseHexColor(color: string): Rgba {
  const hex = normalizeHexColor(color);
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
    a: hex.length === 9 ? Number.parseInt(hex.slice(7, 9), 16) : 255,
  };
}

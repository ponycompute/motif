/**
 * Compact mode, one character per pixel: "." is transparent, "1"-"9" are indices 1-9,
 * "a"-"z" are 10-35 and "A"-"Z" are 36-61. "0" is deliberately unused so that it is
 * never confused with the transparent index.
 */
export const COMPACT_ALPHABET =
  ".123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

export const WIDE_TRANSPARENT = "..";

export type TextGridMode = "compact" | "wide";

/** Wide mode (two hex digits per pixel, space-separated) is for palettes too big for compact. */
export function textGridModeFor(paletteSize: number): TextGridMode {
  return paletteSize <= COMPACT_ALPHABET.length ? "compact" : "wide";
}

import {
  type ColorMode,
  isDirectColor,
  type PixelData,
} from "../sprite/color-mode";
import { base64ToBytes, bytesToBase64 } from "./base64";

/** Cel pixels as base64: indices as bytes, RGBA words as 4 little-endian bytes each. */
export function pixelsToBase64(pixels: PixelData): string {
  return bytesToBase64(
    new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
  );
}

/** Reads pixels written by {@link pixelsToBase64} for a sprite in this colour mode. */
export function base64ToPixels(encoded: string, mode: ColorMode): PixelData {
  const bytes = base64ToBytes(encoded);
  if (!isDirectColor(mode)) {
    return bytes;
  }
  const words = new Uint32Array(Math.floor(bytes.length / 4));
  new Uint8Array(words.buffer).set(bytes.subarray(0, words.length * 4));
  return words;
}

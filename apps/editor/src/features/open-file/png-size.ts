const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** Reads a PNG's width and height from its header, or null when the bytes are not a PNG. */
export function pngSize(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  if (
    bytes.length < 24 ||
    SIGNATURE.some((value, index) => bytes[index] !== value)
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * A first guess at the frame size of a sheet: a strip of square frames when one side is a
 * whole multiple of the other, otherwise the common 32 px, or the whole image if smaller.
 */
export function guessFrameSize(
  width: number,
  height: number,
  max: number,
): { frameWidth: number; frameHeight: number } {
  const side =
    width % height === 0 && width > height
      ? height
      : height % width === 0 && height > width
        ? width
        : 32;
  return {
    frameWidth: Math.min(side, width, max),
    frameHeight: Math.min(side, height, max),
  };
}

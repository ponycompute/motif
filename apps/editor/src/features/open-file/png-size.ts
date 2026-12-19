const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export interface ImageInfo {
  width: number;
  height: number;
  /** A GIF, or a PNG with an animation chunk: it opens as frames by itself. */
  animated: boolean;
}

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

/** Whether a PNG has an acTL chunk before its image data, which makes it an animated PNG. */
function isAnimatedPng(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = SIGNATURE.length;
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (type === "acTL") {
      return true;
    }
    if (type === "IDAT" || type === "IEND") {
      return false;
    }
    offset += 12 + length;
  }
  return false;
}

/**
 * Reads the size of a PNG or GIF, and whether it is animated, from its header; null when the
 * bytes are neither.
 */
export function imageInfo(bytes: Uint8Array): ImageInfo | null {
  const png = pngSize(bytes);
  if (png) {
    return { ...png, animated: isAnimatedPng(bytes) };
  }
  const magic = String.fromCharCode(...bytes.subarray(0, 6));
  if (bytes.length >= 10 && (magic === "GIF87a" || magic === "GIF89a")) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
      width: view.getUint16(6, true),
      height: view.getUint16(8, true),
      animated: true,
    };
  }
  return null;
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

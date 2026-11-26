/** Straight-alpha RGBA pixels placed on the canvas, already clipped to it. */
export interface RgbaPatch {
  x: number;
  y: number;
  width: number;
  height: number;
  rgba: Uint8Array;
}

/** The part of an image placed at (x, y) that lands on the canvas. */
export interface VisibleRect {
  /** Canvas position of the visible part. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Where the visible part starts inside the source image. */
  sourceX: number;
  sourceY: number;
}

export function visibleRect(
  x: number,
  y: number,
  width: number,
  height: number,
  canvasWidth: number,
  canvasHeight: number,
): VisibleRect | undefined {
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  const right = Math.min(canvasWidth, x + width);
  const bottom = Math.min(canvasHeight, y + height);
  if (right <= left || bottom <= top) {
    return undefined;
  }
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    sourceX: left - x,
    sourceY: top - y,
  };
}

/**
 * Builds the on-canvas patch of an image by asking `writePixel` to fill each visible pixel.
 * `writePixel` receives the pixel's index in the source image and the byte offset to write
 * RGBA to.
 */
export function placeImage(
  x: number,
  y: number,
  width: number,
  height: number,
  canvasWidth: number,
  canvasHeight: number,
  writePixel: (sourceIndex: number, target: Uint8Array, offset: number) => void,
): RgbaPatch | undefined {
  const rect = visibleRect(x, y, width, height, canvasWidth, canvasHeight);
  if (!rect) {
    return undefined;
  }
  const rgba = new Uint8Array(rect.width * rect.height * 4);
  for (let row = 0; row < rect.height; row++) {
    const sourceRow = (rect.sourceY + row) * width + rect.sourceX;
    for (let column = 0; column < rect.width; column++) {
      writePixel(sourceRow + column, rgba, (row * rect.width + column) * 4);
    }
  }
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, rgba };
}

/** Places straight-alpha RGBA pixels (4 bytes each, row-major) on the canvas. */
export function placeRgba(
  rgba: Uint8Array,
  x: number,
  y: number,
  width: number,
  height: number,
  canvasWidth: number,
  canvasHeight: number,
): RgbaPatch | undefined {
  const rect = visibleRect(x, y, width, height, canvasWidth, canvasHeight);
  if (!rect) {
    return undefined;
  }
  const patch = new Uint8Array(rect.width * rect.height * 4);
  for (let row = 0; row < rect.height; row++) {
    const start = ((rect.sourceY + row) * width + rect.sourceX) * 4;
    patch.set(
      rgba.subarray(start, start + rect.width * 4),
      row * rect.width * 4,
    );
  }
  return {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    rgba: patch,
  };
}

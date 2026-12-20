import { celToRgba, type Palette, type PixelGrid } from "@motif/core";

/** Pixels as straight-alpha RGBA bytes, the way other apps read them. */
export function gridToRgba(
  grid: PixelGrid,
  palette: Palette,
): Uint8ClampedArray {
  return celToRgba(
    palette,
    grid.pixels,
    new Uint8ClampedArray(grid.pixels.length * 4),
  );
}

/**
 * Puts the pixels on the system clipboard as a PNG, so other apps can paste them. Quietly
 * does nothing where the browser does not allow it (an insecure page, no permission).
 */
export async function writeGridToClipboard(
  grid: PixelGrid,
  palette: Palette,
): Promise<boolean> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    return false;
  }
  const canvas = document.createElement("canvas");
  canvas.width = grid.width;
  canvas.height = grid.height;
  const context = canvas.getContext("2d");
  if (!context) {
    return false;
  }
  const image = context.createImageData(grid.width, grid.height);
  image.data.set(gridToRgba(grid, palette));
  context.putImageData(image, 0, 0);
  try {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) {
      return false;
    }
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Replaces whatever image is on the system clipboard, so a later paste takes Motif's own
 * copy (such as copied cels) rather than an older picture.
 */
export async function markClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    // Not allowed here; a paste then reads whatever the clipboard holds.
  }
}

/** The first image file in a paste, if there is one. */
export function pastedImage(data: DataTransfer | null): File | null {
  for (const item of data?.items ?? []) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      return item.getAsFile();
    }
  }
  return null;
}

/** Whether an RGBA image shows exactly these pixels. */
export function sameImage(
  image: { width: number; height: number; rgba: Uint8ClampedArray },
  grid: PixelGrid,
  rgba: Uint8ClampedArray,
): boolean {
  if (image.width !== grid.width || image.height !== grid.height) {
    return false;
  }
  for (let index = 0; index < rgba.length; index += 4) {
    const alpha = rgba[index + 3];
    if (Math.abs(image.rgba[index + 3] - alpha) > 1) {
      return false;
    }
    // Fully clear pixels may come back with any colour.
    if (alpha === 0) {
      continue;
    }
    for (let channel = 0; channel < 3; channel++) {
      if (Math.abs(image.rgba[index + channel] - rgba[index + channel]) > 1) {
        return false;
      }
    }
  }
  return true;
}

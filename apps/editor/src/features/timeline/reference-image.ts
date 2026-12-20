import { referenceLayerOps, type Sprite } from "@motif/core";

/** Reads an image file into RGBA with the browser's own decoders (PNG, JPEG, WebP, ...). */
export async function decodeImageFile(
  file: Blob,
): Promise<{ width: number; height: number; rgba: Uint8ClampedArray }> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("This browser cannot read images.");
  }
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, rgba: data };
}

/** The ops that put an image file on a new reference layer. */
export async function referenceImageOps(sprite: Sprite, file: File) {
  const image = await decodeImageFile(file);
  const name = file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "Reference";
  return referenceLayerOps(sprite, image, name);
}

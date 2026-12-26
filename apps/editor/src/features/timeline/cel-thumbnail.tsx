import { celToRgba, type PixelData } from "@motif/core";
import { memo, useEffect, useRef } from "react";
import { resamplePixels, thumbnailSize } from "./cel-pixels";

interface CelThumbnailProps {
  /** The palette's colours; a changed palette is a new array. */
  colors: string[];
  pixels: PixelData | undefined;
  /** The pixels' `pixelVersion`, which moves when they change in place. */
  version: number;
  /** The cel's size. */
  width: number;
  height: number;
}

/** One cel drawn on its own, small, for the timeline grid. Redrawn only when that cel changes. */
export const CelThumbnail = memo(function CelThumbnail({
  colors,
  pixels,
  version,
  width,
  height,
}: CelThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = thumbnailSize(width, height);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version stands for in-place pixel changes; size follows from width and height.
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context || !pixels) {
      return;
    }
    const image = context.createImageData(size.width, size.height);
    const shown = resamplePixels(pixels, { width, height }, size);
    celToRgba({ colors }, shown, image.data);
    context.putImageData(image, 0, 0);
  }, [colors, pixels, version, width, height]);
  return (
    <canvas
      ref={canvasRef}
      className="cel-thumbnail"
      width={size.width}
      height={size.height}
    />
  );
});

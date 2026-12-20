import {
  isCelEmpty as celIsEmpty,
  celToRgba,
  type PixelData,
  type Sprite,
} from "@motif/core";
import { useEffect, useRef } from "react";

interface CelThumbnailProps {
  sprite: Sprite;
  /** Bumped when pixels change in place. */
  revision: number;
  pixels: PixelData | undefined;
}

/** One cel drawn on its own, small, for the timeline grid. */
export function CelThumbnail({ sprite, revision, pixels }: CelThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision stands for in-place pixel changes.
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context || !pixels) {
      return;
    }
    const image = context.createImageData(sprite.width, sprite.height);
    celToRgba(sprite.palette, pixels, image.data);
    context.putImageData(image, 0, 0);
  }, [sprite, revision, pixels]);
  return (
    <canvas
      ref={canvasRef}
      className="cel-thumbnail"
      width={sprite.width}
      height={sprite.height}
    />
  );
}

export function isEmptyCel(pixels: PixelData | undefined): boolean {
  return celIsEmpty(pixels);
}

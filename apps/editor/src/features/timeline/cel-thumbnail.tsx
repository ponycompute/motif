import { parseHexColor, type Sprite } from "@motif/core";
import { useEffect, useRef } from "react";

interface CelThumbnailProps {
  sprite: Sprite;
  /** Bumped when pixels change in place. */
  revision: number;
  pixels: Uint8Array | undefined;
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
    const lookup = sprite.palette.colors.map(parseHexColor);
    const image = context.createImageData(sprite.width, sprite.height);
    for (let index = 0; index < pixels.length; index++) {
      const color = lookup[pixels[index]];
      if (color && color.a > 0) {
        image.data.set([color.r, color.g, color.b, color.a], index * 4);
      }
    }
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

export function isEmptyCel(pixels: Uint8Array | undefined): boolean {
  return !pixels || pixels.every((value) => value === 0);
}

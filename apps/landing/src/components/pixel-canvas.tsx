import type { Sprite } from "@motif/core";
import { useEffect, useRef } from "react";
import { frameImage } from "../art/sprite";

interface PixelCanvasProps {
  sprite: Sprite;
  frameId: string;
  /** Bumped when the sprite's pixels change in place. */
  version?: number;
  /** Drawn as an overlay: outlines around these pixels, as Motif's contact sheets do. */
  outline?: Uint8Array;
  className?: string;
  label: string;
}

const OUTLINE = [0, 230, 255, 255];

/** A sprite frame at its real pixels, enlarged by CSS without smoothing. */
export function PixelCanvas({
  sprite,
  frameId,
  version = 0,
  outline,
  className,
  label,
}: PixelCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version stands for in-place pixel changes.
  useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!context) {
      return;
    }
    const image = frameImage(sprite, frameId);
    if (outline) {
      outline.forEach((changed, index) => {
        if (changed) {
          image.data.set(OUTLINE, index * 4);
        }
      });
    }
    context.putImageData(image, 0, 0);
  }, [sprite, frameId, version, outline]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      width={sprite.width}
      height={sprite.height}
      className={className}
      style={{ imageRendering: "pixelated" }}
    />
  );
}

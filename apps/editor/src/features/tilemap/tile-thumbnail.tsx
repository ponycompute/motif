import { celToRgba, type Sprite, tilePixelIndex } from "@motif/core";
import { useEffect, useRef } from "react";

/** One tile of a tileset, drawn small. */
export function TileThumbnail({
  sprite,
  tile,
  width,
  height,
  orientation = 0,
}: {
  sprite: Sprite;
  tile: readonly number[];
  width: number;
  height: number;
  /** Flip flags to show the tile with, as a grid cell carries them. */
  orientation?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { colors } = sprite.palette;
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) {
      return;
    }
    const image = context.createImageData(width, height);
    const shown = Array.from({ length: width * height }, (_, index) =>
      orientation === 0
        ? tile[index]
        : tile[
            tilePixelIndex(
              orientation,
              index % width,
              Math.floor(index / width),
              width,
              height,
            )
          ],
    );
    const pixels =
      sprite.colorMode === "indexed"
        ? Uint8Array.from(shown)
        : Uint32Array.from(shown);
    celToRgba({ colors }, pixels, image.data);
    context.putImageData(image, 0, 0);
  }, [sprite, colors, tile, width, height, orientation]);
  return (
    <canvas
      ref={canvasRef}
      className="tile-thumbnail"
      width={width}
      height={height}
    />
  );
}

import { celToRgba, type Sprite } from "@motif/core";
import { useEffect, useRef } from "react";

/** One tile of a tileset, drawn small. */
export function TileThumbnail({
  sprite,
  tile,
  width,
  height,
}: {
  sprite: Sprite;
  tile: readonly number[];
  width: number;
  height: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) {
      return;
    }
    const image = context.createImageData(width, height);
    const pixels =
      sprite.colorMode === "indexed"
        ? Uint8Array.from(tile)
        : Uint32Array.from(tile);
    celToRgba(sprite.palette, pixels, image.data);
    context.putImageData(image, 0, 0);
  }, [sprite, tile, width, height]);
  return (
    <canvas
      ref={canvasRef}
      className="tile-thumbnail"
      width={width}
      height={height}
    />
  );
}

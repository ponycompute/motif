import { useEffect, useRef } from "react";

const SCALE = 8;

/**
 * Thin cyan lines around the pixels that changed, the way Motif's contact sheets mark
 * changes for the agent. Drawn at 8x so the lines stay finer than a sprite pixel.
 */
export function ChangeOutline({
  mask,
  width,
  height,
}: {
  mask: Uint8Array;
  width: number;
  height: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!context) {
      return;
    }
    context.clearRect(0, 0, width * SCALE, height * SCALE);
    context.fillStyle = "rgb(0 230 255)";
    const changed = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!changed(x, y)) {
          continue;
        }
        const left = x * SCALE;
        const top = y * SCALE;
        if (!changed(x, y - 1)) context.fillRect(left, top, SCALE, 1);
        if (!changed(x, y + 1))
          context.fillRect(left, top + SCALE - 1, SCALE, 1);
        if (!changed(x - 1, y)) context.fillRect(left, top, 1, SCALE);
        if (!changed(x + 1, y))
          context.fillRect(left + SCALE - 1, top, 1, SCALE);
      }
    }
  }, [mask, width, height]);
  return (
    <canvas
      ref={ref}
      aria-hidden
      width={width * SCALE}
      height={height * SCALE}
      className="pointer-events-none absolute inset-0 size-full"
    />
  );
}

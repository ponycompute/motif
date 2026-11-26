import { useEffect, useRef } from "react";

const COLORS = ["--mark-purple", "--mark-blue", "--mark-green"];

/** A deterministic pseudo-random sequence, so the band looks the same on every visit. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/**
 * A band of loose pixels in the mark's colours, thick in the middle and thinning out at the
 * edges: the brand's texture, drawn on a canvas rather than shipped as an image.
 */
export function PixelField({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) {
      return;
    }
    const draw = (): void => {
      const context = canvas.getContext("2d");
      if (!context) {
        return;
      }
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.scale(ratio, ratio);
      const style = getComputedStyle(canvas);
      const colors = COLORS.map((name) => style.getPropertyValue(name).trim());
      const cell = 8;
      const columns = Math.ceil(width / cell);
      const rows = Math.ceil(height / cell);
      const next = random(7);
      for (let column = 0; column < columns; column++) {
        // A slow wave decides how tall the band is at this column.
        const wave = 0.5 + 0.5 * Math.sin(column / 9) * Math.cos(column / 23);
        for (let row = 0; row < rows; row++) {
          const fromMiddle = Math.abs(row / rows - 0.5) * 2;
          const chance = (1 - fromMiddle) ** 2 * (0.25 + wave * 0.55);
          if (next() < chance) {
            context.fillStyle = colors[Math.floor(next() * colors.length)];
            context.globalAlpha = 0.35 + next() * 0.65;
            context.fillRect(
              column * cell + 1,
              row * cell + 1,
              cell - 2,
              cell - 2,
            );
          }
        }
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  return (
    <canvas ref={ref} aria-hidden className={`block w-full ${className}`} />
  );
}

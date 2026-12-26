import { useEffect, useRef, useState } from "react";
import {
  drawScene,
  drawSlime,
  GROUND_HEIGHT,
  HOP,
  SCENE_SLIMES,
} from "../art/scene";
import { useTicks } from "./use-ticks";

/** CSS pixels per art pixel. */
const SCALE = 4;

const useNight = (): boolean => {
  const [night, setNight] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setNight(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return night;
};

/** The pixel landscape, filling its positioned parent. Day in light mode, night in dark. */
export function Scene() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [backdrop, setBackdrop] = useState<ImageData | null>(null);
  const night = useNight();
  const ticks = useTicks(ref, 110);

  useEffect(() => {
    const parent = ref.current?.parentElement;
    if (!parent) {
      return;
    }
    const observer = new ResizeObserver(() =>
      setSize({
        width: Math.ceil(parent.clientWidth / SCALE),
        height: Math.ceil(parent.clientHeight / SCALE),
      }),
    );
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (size.width > 0 && size.height > 0) {
      setBackdrop(drawScene(size.width, size.height, night));
    }
  }, [size, night]);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !backdrop) {
      return;
    }
    if (canvas.width !== backdrop.width || canvas.height !== backdrop.height) {
      canvas.width = backdrop.width;
      canvas.height = backdrop.height;
    }
    context.putImageData(backdrop, 0, 0);
    for (const slime of SCENE_SLIMES) {
      drawSlime(
        context,
        slime,
        slime.at * backdrop.width,
        backdrop.height - GROUND_HEIGHT + 2,
        HOP[(ticks + slime.phase) % HOP.length],
      );
    }
  }, [backdrop, ticks]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className="pixelated absolute bottom-0 left-0"
      style={{ width: size.width * SCALE, height: size.height * SCALE }}
    />
  );
}

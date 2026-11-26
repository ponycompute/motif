import type { Sprite } from "@motif/core";
import { useEffect, useState } from "react";

/**
 * While playing, steps through the frames using each frame's own duration. Returns the id
 * of the frame to show, or null when not playing.
 */
export function usePlayback(
  sprite: Sprite | null,
  playing: boolean,
  startFrame: string,
): string | null {
  const [position, setPosition] = useState(0);
  const frames = sprite?.frames ?? [];
  const frameCount = frames.length;

  // biome-ignore lint/correctness/useExhaustiveDependencies: playback restarts from the active frame only when it is switched on.
  useEffect(() => {
    if (playing) {
      setPosition(
        Math.max(
          0,
          frames.findIndex((frame) => frame.id === startFrame),
        ),
      );
    }
  }, [playing]);

  const current = frames[position % Math.max(1, frameCount)];
  const durationMs = current?.durationMs ?? 100;
  useEffect(() => {
    if (!playing || frameCount < 2) {
      return;
    }
    const timer = setTimeout(
      () => setPosition((value) => (value + 1) % frameCount),
      durationMs,
    );
    return () => clearTimeout(timer);
  }, [playing, frameCount, durationMs]);

  return playing && current ? current.id : null;
}

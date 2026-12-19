import { playOrder, type Sprite } from "@motif/core";
import { useEffect, useState } from "react";

export interface PlaybackOptions {
  /** Plays only this tag's frames, over and over, in the tag's direction. */
  loopTag: string | null;
  /** 1 plays at the frames' own durations; 2 plays twice as fast. */
  speed: number;
}

export const PLAYBACK_SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4] as const;

/** Frame positions in the order playback visits them, looping back to the first. */
export function playbackSequence(
  sprite: Sprite | null,
  loopTag: string | null,
): number[] {
  const frames = sprite?.frames ?? [];
  const tag = loopTag
    ? sprite?.tags.find((candidate) => candidate.name === loopTag)
    : undefined;
  if (tag) {
    const from = frames.findIndex((frame) => frame.id === tag.fromFrame);
    const to = frames.findIndex((frame) => frame.id === tag.toFrame);
    if (from >= 0 && to >= from) {
      return playOrder(from, to, tag.direction);
    }
  }
  return playOrder(0, frames.length - 1);
}

/**
 * While playing, steps through the frames using each frame's own duration, scaled by the
 * speed. Returns the id of the frame to show, or null when not playing.
 */
export function usePlayback(
  sprite: Sprite | null,
  playing: boolean,
  startFrame: string,
  { loopTag, speed }: PlaybackOptions,
): string | null {
  const [step, setStep] = useState(0);
  const frames = sprite?.frames ?? [];
  const sequence = playbackSequence(sprite, loopTag);
  const length = sequence.length;
  const sequenceKey = sequence.join(",");

  // Playback starts from the active frame, or the start of the loop when that frame is outside it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: restarts only when switched on or the loop changes.
  useEffect(() => {
    if (playing) {
      const start = frames.findIndex((frame) => frame.id === startFrame);
      setStep(Math.max(0, sequence.indexOf(start)));
    }
  }, [playing, sequenceKey]);

  const current = frames[sequence[step % Math.max(1, length)]];
  const durationMs = Math.max(
    10,
    Math.round((current?.durationMs ?? 100) / speed),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: step restarts the timer on every frame, even when durations repeat.
  useEffect(() => {
    if (!playing || length < 2) {
      return;
    }
    const timer = setTimeout(
      () => setStep((value) => (value + 1) % length),
      durationMs,
    );
    return () => clearTimeout(timer);
  }, [playing, length, durationMs, step]);

  return playing && current ? current.id : null;
}

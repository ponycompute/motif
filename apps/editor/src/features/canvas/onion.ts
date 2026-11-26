import { flattenFrame, type Sprite } from "@motif/core";

export interface OnionOptions {
  before: number;
  after: number;
  /** How visible the nearest frame is, 0 to 1; farther ones fade from there. */
  opacity: number;
  /** Earlier frames reddish, later ones bluish. */
  tint: boolean;
}

export interface OnionFrame {
  index: number;
  distance: number;
  side: "before" | "after";
}

/** The frames to show faintly around `frameIndex`, farthest first so the nearest lands on top. */
export function onionFrames(
  frameCount: number,
  frameIndex: number,
  options: Pick<OnionOptions, "before" | "after">,
): OnionFrame[] {
  const frames: OnionFrame[] = [];
  for (let distance = 1; distance <= options.before; distance++) {
    if (frameIndex - distance >= 0) {
      frames.push({ index: frameIndex - distance, distance, side: "before" });
    }
  }
  for (let distance = 1; distance <= options.after; distance++) {
    if (frameIndex + distance < frameCount) {
      frames.push({ index: frameIndex + distance, distance, side: "after" });
    }
  }
  return frames.sort((a, b) => b.distance - a.distance);
}

const TINTS = {
  before: [255, 64, 64],
  after: [64, 128, 255],
} as const;
const TINT_STRENGTH = 0.6;

/** The surrounding frames composited into one faint RGBA image, or null when there are none. */
export function composeOnion(
  sprite: Sprite,
  frameIndex: number,
  options: OnionOptions,
): Uint8ClampedArray | null {
  const frames = onionFrames(sprite.frames.length, frameIndex, options);
  if (frames.length === 0) {
    return null;
  }
  const farthest = Math.max(options.before, options.after);
  const output = new Uint8ClampedArray(sprite.width * sprite.height * 4);
  for (const { index, distance, side } of frames) {
    const frame = sprite.frames[index];
    if (!frame) {
      continue;
    }
    const weight = (options.opacity * (farthest - distance + 1)) / farthest;
    const source = flattenFrame(sprite, frame.id);
    const tint = TINTS[side];
    for (let offset = 0; offset < source.length; offset += 4) {
      const sourceAlpha = (source[offset + 3] / 255) * weight;
      if (sourceAlpha <= 0) {
        continue;
      }
      const destinationAlpha = output[offset + 3] / 255;
      const alpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha);
      for (let channel = 0; channel < 3; channel++) {
        const color = options.tint
          ? source[offset + channel] * (1 - TINT_STRENGTH) +
            tint[channel] * TINT_STRENGTH
          : source[offset + channel];
        output[offset + channel] =
          (color * sourceAlpha +
            output[offset + channel] * destinationAlpha * (1 - sourceAlpha)) /
          alpha;
      }
      output[offset + 3] = alpha * 255;
    }
  }
  return output;
}

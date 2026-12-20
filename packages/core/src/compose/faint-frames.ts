import { packPalette } from "../palette/packed";
import type { Sprite } from "../sprite/sprite";
import { coreWasm, reserveRegions, trimScratch } from "../wasm/runtime";
import {
  compositedLayers,
  flattenFrameReference,
  flattenIntoWasm,
  hasReferenceLayers,
  usesLayerCompositing,
  withoutReferenceLayers,
} from "./flatten";

/** One frame to draw faintly: its alpha scaled by `weight`, its colour pulled toward `tint`. */
export interface FaintFrame {
  frameId: string;
  /** 0 to 1. */
  weight: number;
  /** RGB to pull the colour toward, or null to keep it. */
  tint: readonly [number, number, number] | null;
}

/**
 * Flattens each frame and blends them, in order, into one faint RGBA image: what the editor's
 * onion skin shows around the current frame. `tintStrength` (0 to 1) is how far tinted frames
 * move toward their tint.
 *
 * Runs in the Rust core where WebAssembly is available and gives the same bytes as
 * {@link composeFaintFramesReference}.
 */
export function composeFaintFrames(
  sprite: Sprite,
  frames: readonly FaintFrame[],
  tintStrength: number,
): Uint8ClampedArray {
  // Reference layers are not part of the animation.
  if (hasReferenceLayers(sprite)) {
    return composeFaintFrames(
      withoutReferenceLayers(sprite),
      frames,
      tintStrength,
    );
  }
  const core = coreWasm();
  const output = core ? composeInWasm(sprite, frames, tintStrength) : null;
  return output ?? composeFaintFramesReference(sprite, frames, tintStrength);
}

function composeInWasm(
  sprite: Sprite,
  frames: readonly FaintFrame[],
  tintStrength: number,
): Uint8ClampedArray | null {
  const core = coreWasm();
  if (!core || usesLayerCompositing(sprite)) {
    return null;
  }
  const pixelCount = sprite.width * sprite.height;
  const ids = new Set(sprite.frames.map((frame) => frame.id));
  if (frames.some((frame) => !ids.has(frame.frameId))) {
    // The reference throws frame_not_found; let it.
    return null;
  }
  const palette = packPalette(sprite.palette.colors);
  const perFrame = frames.map((frame) =>
    compositedLayers(sprite, frame.frameId),
  );
  const mostLayers = Math.max(1, ...perFrame.map((layers) => layers.length));
  const sizes = [
    palette.length * 4,
    mostLayers * 8,
    mostLayers * pixelCount,
    pixelCount * 4,
    pixelCount * 4,
  ];
  const [paletteAt, opacitiesAt, pixelsAt, flatAt, outputAt] = reserveRegions(
    core,
    sizes,
  );
  new Uint8Array(core.memory.buffer, outputAt, pixelCount * 4).fill(0);
  let ok = true;
  for (let index = 0; index < frames.length && ok; index++) {
    const { weight, tint } = frames[index];
    const layers = perFrame[index];
    if (layers.length === 0) {
      // Nothing visible: transparent. Still blended, as the reference does, for odd weights.
      new Uint8Array(core.memory.buffer, flatAt, pixelCount * 4).fill(0);
    } else {
      ok = flattenIntoWasm(
        core,
        palette,
        layers,
        pixelCount,
        { palette: paletteAt, opacities: opacitiesAt, pixels: pixelsAt },
        flatAt,
      );
    }
    if (ok) {
      core.onion_blend_frame(
        flatAt,
        outputAt,
        pixelCount,
        weight,
        tint ? 1 : 0,
        tint?.[0] ?? 0,
        tint?.[1] ?? 0,
        tint?.[2] ?? 0,
        tintStrength,
      );
    }
  }
  const output = ok
    ? new Uint8ClampedArray(
        core.memory.buffer,
        outputAt,
        pixelCount * 4,
      ).slice()
    : null;
  trimScratch(
    core,
    sizes.reduce((sum, size) => sum + size, 0),
  );
  return output;
}

/** The TypeScript version: the behaviour the Rust core reproduces, bit for bit. */
export function composeFaintFramesReference(
  sprite: Sprite,
  frames: readonly FaintFrame[],
  tintStrength: number,
): Uint8ClampedArray {
  const output = new Uint8ClampedArray(sprite.width * sprite.height * 4);
  for (const { frameId, weight, tint } of frames) {
    const source = flattenFrameReference(sprite, frameId);
    for (let offset = 0; offset < source.length; offset += 4) {
      const sourceAlpha = (source[offset + 3] / 255) * weight;
      if (sourceAlpha <= 0) {
        continue;
      }
      const destinationAlpha = output[offset + 3] / 255;
      const alpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha);
      for (let channel = 0; channel < 3; channel++) {
        const color = tint
          ? source[offset + channel] * (1 - tintStrength) +
            tint[channel] * tintStrength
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

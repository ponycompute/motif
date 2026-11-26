import { MotifError } from "@motif/core";
import { ByteBuffer } from "./byte-buffer";
import { lzwEncode } from "./lzw";
import { indexFrames } from "./palette";

export interface GifFrame {
  rgba: Uint8ClampedArray;
  durationMs: number;
}

export interface GifOptions {
  /** Times to play; 0 (default) loops forever. */
  loop?: number;
}

const MAX_DIMENSION = 65535;
const MAX_DELAY_CS = 65535;
// Browsers replace 0 and 1 centisecond delays with about 10.
const MIN_DELAY_CS = 2;
const MAX_LOOP = 65536;
const SUB_BLOCK_SIZE = 255;
const DISPOSE_TO_BACKGROUND = 2;

/**
 * Encodes same-sized straight-alpha RGBA frames as an animated GIF89a. Alpha below 128 becomes
 * transparent and the rest opaque; more than 255 colours (256 with no transparency) are
 * reduced by median cut.
 */
export function encodeGif(
  frames: GifFrame[],
  width: number,
  height: number,
  options: GifOptions = {},
): Uint8Array {
  const loop = options.loop ?? 0;
  validate(frames, width, height, loop);

  const { colors, transparentIndex, indices } = indexFrames(
    frames.map((frame) => frame.rgba),
  );
  let tableBits = 1;
  while (1 << tableBits < colors.length) {
    tableBits++;
  }
  const minCodeSize = Math.max(2, tableBits);
  const output = new ByteBuffer();

  output.pushAll([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // "GIF89a"
  output.pushUint16(width);
  output.pushUint16(height);
  // Global colour table present, 8 bits per primary, table of 2^tableBits entries.
  output.push(0x80 | (7 << 4) | (tableBits - 1));
  output.push(transparentIndex ?? 0); // background, which disposal restores to
  output.push(0); // square pixels
  for (let index = 0; index < 1 << tableBits; index++) {
    const color = colors[index] ?? 0;
    output.pushAll([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff]);
  }

  // Without the NETSCAPE block a GIF plays once; its count is repeats after the first play.
  if (loop !== 1) {
    output.pushAll([0x21, 0xff, 0x0b]);
    output.pushAll([..."NETSCAPE2.0"].map((char) => char.charCodeAt(0)));
    output.pushAll([3, 1]);
    output.pushUint16(loop === 0 ? 0 : loop - 1);
    output.push(0);
  }

  const delays = centisecondDelays(frames.map((frame) => frame.durationMs));
  indices.forEach((frameIndices, frameIndex) => {
    // Every frame covers the whole canvas and is cleared after showing, so its
    // transparent pixels never reveal the frame before it.
    output.pushAll([0x21, 0xf9, 4]);
    output.push(
      (DISPOSE_TO_BACKGROUND << 2) | (transparentIndex === undefined ? 0 : 1),
    );
    output.pushUint16(delays[frameIndex]);
    output.push(transparentIndex ?? 0);
    output.push(0);

    output.push(0x2c);
    output.pushUint16(0);
    output.pushUint16(0);
    output.pushUint16(width);
    output.pushUint16(height);
    output.push(0); // no local colour table, not interlaced

    output.push(minCodeSize);
    const data = lzwEncode(frameIndices, minCodeSize);
    for (let offset = 0; offset < data.length; offset += SUB_BLOCK_SIZE) {
      const block = data.subarray(offset, offset + SUB_BLOCK_SIZE);
      output.push(block.length);
      output.pushAll(block);
    }
    output.push(0);
  });

  output.push(0x3b);
  return output.toBytes();
}

/**
 * Rounds each duration to centiseconds while tracking the running total, so rounding errors
 * cancel out instead of accumulating. Delays raised to the minimum are paid back by later
 * frames where possible.
 */
function centisecondDelays(durationsMs: number[]): number[] {
  let elapsedMs = 0;
  let emittedCs = 0;
  return durationsMs.map((durationMs) => {
    elapsedMs += durationMs;
    const delay = Math.min(
      MAX_DELAY_CS,
      Math.max(MIN_DELAY_CS, Math.round(elapsedMs / 10) - emittedCs),
    );
    emittedCs += delay;
    return delay;
  });
}

function validate(
  frames: GifFrame[],
  width: number,
  height: number,
  loop: number,
): void {
  for (const [name, value] of [
    ["width", width],
    ["height", height],
  ] as const) {
    if (!Number.isInteger(value) || value < 1 || value > MAX_DIMENSION) {
      throw new MotifError(
        "invalid_argument",
        `GIF ${name} must be an integer from 1 to ${MAX_DIMENSION}; got ${value}.`,
      );
    }
  }
  if (frames.length === 0) {
    throw new MotifError("invalid_argument", "A GIF needs at least one frame.");
  }
  const expectedLength = width * height * 4;
  frames.forEach((frame, index) => {
    if (frame.rgba.length !== expectedLength) {
      throw new MotifError(
        "invalid_argument",
        `GIF frame ${index} has ${frame.rgba.length} bytes; a ${width}x${height} frame needs ${expectedLength}.`,
      );
    }
    if (
      !Number.isFinite(frame.durationMs) ||
      frame.durationMs < 0 ||
      frame.durationMs > MAX_DELAY_CS * 10
    ) {
      throw new MotifError(
        "invalid_argument",
        `GIF frame ${index} duration must be from 0 to ${MAX_DELAY_CS * 10} ms; got ${frame.durationMs}.`,
      );
    }
  });
  if (!Number.isInteger(loop) || loop < 0 || loop > MAX_LOOP) {
    throw new MotifError(
      "invalid_argument",
      `GIF loop must be an integer from 0 (forever) to ${MAX_LOOP}; got ${loop}.`,
    );
  }
}

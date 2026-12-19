// Implemented from the GIF89a specification: https://www.w3.org/Graphics/GIF/spec-gif89a.txt
import { MotifError } from "@motif/core";
import type { DecodedAnimation } from "../png/decode";

/** Most pixels Motif reads from one GIF frame, as for a PNG. */
const MAX_PIXELS = 64 * 1024 * 1024;
/** Browsers show a frame of 0 or 1 hundredths of a second for this long instead. */
const SHORT_DELAY_MS = 100;

function damaged(): MotifError {
  return new MotifError(
    "invalid_argument",
    "This GIF file is damaged or cut short, so it cannot be read.",
  );
}

/**
 * Decodes one frame's LZW data into colour-table indices. Forgiving, as viewers are: a stream
 * cut short leaves the remaining pixels at `fill`, and anything after the end code is ignored.
 */
function lzwDecode(
  data: Uint8Array,
  minCodeSize: number,
  pixelCount: number,
  fill: number,
): Uint8Array {
  if (minCodeSize < 1 || minCodeSize > 11) {
    throw damaged();
  }
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  const prefixes = new Int32Array(4096);
  const suffixes = new Uint8Array(4096);
  const lengths = new Uint16Array(4096);
  for (let code = 0; code < clearCode; code++) {
    prefixes[code] = -1;
    suffixes[code] = code;
    lengths[code] = 1;
  }
  const output = new Uint8Array(pixelCount).fill(fill);
  let written = 0;
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  let previous = -1;
  let position = 0;
  let bitBuffer = 0;
  let bitCount = 0;

  const firstOf = (code: number): number => {
    let current = code;
    while (prefixes[current] !== -1) {
      current = prefixes[current];
    }
    return suffixes[current];
  };
  const emit = (code: number): void => {
    const length = lengths[code];
    let current = code;
    for (let offset = length - 1; offset >= 0; offset--) {
      if (written + offset < pixelCount) {
        output[written + offset] = suffixes[current];
      }
      current = prefixes[current];
    }
    written += length;
  };

  while (written < pixelCount) {
    while (bitCount < codeSize && position < data.length) {
      bitBuffer |= data[position++] << bitCount;
      bitCount += 8;
    }
    if (bitCount < codeSize) {
      break;
    }
    const code = bitBuffer & ((1 << codeSize) - 1);
    bitBuffer >>>= codeSize;
    bitCount -= codeSize;
    if (code === clearCode) {
      codeSize = minCodeSize + 1;
      nextCode = endCode + 1;
      previous = -1;
      continue;
    }
    if (code === endCode) {
      break;
    }
    if (previous === -1) {
      if (code >= clearCode) {
        break;
      }
      emit(code);
      previous = code;
      continue;
    }
    if (code > nextCode) {
      break;
    }
    const first = code === nextCode ? firstOf(previous) : firstOf(code);
    if (nextCode < 4096) {
      prefixes[nextCode] = previous;
      suffixes[nextCode] = first;
      lengths[nextCode] = lengths[previous] + 1;
      nextCode++;
      if (nextCode === 1 << codeSize && codeSize < 12) {
        codeSize++;
      }
    }
    emit(code);
    previous = code;
  }
  return output;
}

/** Rows of an interlaced image in the order they are stored: every 8th from 0, from 4, ... */
function interlacedRows(height: number): number[] {
  const rows: number[] = [];
  for (const [start, step] of [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2],
  ]) {
    for (let row = start; row < height; row += step) {
      rows.push(row);
    }
  }
  return rows;
}

/**
 * Decodes a GIF into its frames as a browser shows them: each frame drawn over what the frames
 * before it left, by their disposal methods. Colours are straight-alpha RGBA.
 */
export function decodeGif(bytes: Uint8Array): DecodedAnimation {
  let position = 0;
  const byte = (): number => {
    if (position >= bytes.length) {
      throw damaged();
    }
    return bytes[position++];
  };
  const uint16 = (): number => byte() | (byte() << 8);
  const take = (length: number): Uint8Array => {
    if (position + length > bytes.length) {
      throw damaged();
    }
    position += length;
    return bytes.subarray(position - length, position);
  };
  const subBlocks = (): Uint8Array => {
    const parts: Uint8Array[] = [];
    let total = 0;
    // A file cut short inside its data is read up to where it ends.
    while (position < bytes.length) {
      const size = bytes[position++];
      if (size === 0) {
        break;
      }
      const part = bytes.subarray(
        position,
        Math.min(bytes.length, position + size),
      );
      position += size;
      parts.push(part);
      total += part.length;
    }
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
    }
    return joined;
  };

  const signature = String.fromCharCode(...take(6));
  if (signature !== "GIF89a" && signature !== "GIF87a") {
    throw new MotifError("invalid_argument", "This is not a GIF file.");
  }
  const width = uint16();
  const height = uint16();
  if (width < 1 || height < 1) {
    throw damaged();
  }
  if (width * height > MAX_PIXELS) {
    throw new MotifError(
      "invalid_argument",
      `This GIF is ${width}x${height} pixels, which is more than Motif opens.`,
    );
  }
  const packed = byte();
  byte(); // background colour index: browsers show transparency instead
  byte(); // pixel aspect ratio
  const globalTable =
    packed & 0x80 ? take(3 * (1 << ((packed & 7) + 1))) : undefined;

  const canvas = new Uint8Array(width * height * 4);
  const frames: DecodedAnimation["frames"] = [];
  let control = { delayCs: 0, disposal: 0, transparent: -1 };
  while (position < bytes.length) {
    const introducer = byte();
    if (introducer === 0x3b) {
      break;
    }
    if (introducer === 0x21) {
      const label = byte();
      const body = subBlocks();
      if (label === 0xf9 && body.length >= 4) {
        control = {
          disposal: (body[0] >> 2) & 7,
          delayCs: body[1] | (body[2] << 8),
          transparent: body[0] & 1 ? body[3] : -1,
        };
      }
      continue;
    }
    if (introducer !== 0x2c) {
      // Junk where a block should start: keep the frames read so far.
      break;
    }
    const left = uint16();
    const top = uint16();
    const frameWidth = uint16();
    const frameHeight = uint16();
    const framePacked = byte();
    const table =
      framePacked & 0x80
        ? take(3 * (1 << ((framePacked & 7) + 1)))
        : globalTable;
    const interlaced = (framePacked & 0x40) !== 0;
    const minCodeSize = byte();
    const pixelCount = frameWidth * frameHeight;
    if (pixelCount > MAX_PIXELS) {
      throw damaged();
    }
    const fill = Math.max(control.transparent, 0);
    const indices = lzwDecode(subBlocks(), minCodeSize, pixelCount, fill);
    if (!table) {
      throw damaged();
    }

    const before = control.disposal === 3 ? canvas.slice() : undefined;
    const rows = interlaced ? interlacedRows(frameHeight) : undefined;
    for (let stored = 0; stored < frameHeight; stored++) {
      const y = top + (rows ? rows[stored] : stored);
      if (y >= height) {
        continue;
      }
      for (let column = 0; column < frameWidth; column++) {
        const x = left + column;
        if (x >= width) {
          continue;
        }
        const index = indices[stored * frameWidth + column];
        if (index === control.transparent || index * 3 + 2 >= table.length) {
          continue;
        }
        const target = (y * width + x) * 4;
        canvas[target] = table[index * 3];
        canvas[target + 1] = table[index * 3 + 1];
        canvas[target + 2] = table[index * 3 + 2];
        canvas[target + 3] = 255;
      }
    }
    frames.push({
      rgba: canvas.slice(),
      durationMs: control.delayCs <= 1 ? SHORT_DELAY_MS : control.delayCs * 10,
    });
    if (control.disposal === 2) {
      for (let y = top; y < Math.min(height, top + frameHeight); y++) {
        const start = (y * width + left) * 4;
        const end = (y * width + Math.min(width, left + frameWidth)) * 4;
        canvas.fill(0, start, Math.max(start, end));
      }
    } else if (before) {
      canvas.set(before);
    }
    control = { delayCs: 0, disposal: 0, transparent: -1 };
  }
  if (frames.length === 0) {
    throw damaged();
  }
  return { width, height, frames, reducedDepth: false };
}

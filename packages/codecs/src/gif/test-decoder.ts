/**
 * A strict GIF decoder for tests: it throws on anything malformed rather than guessing,
 * so encoder bugs surface instead of being papered over.
 */

export interface DecodedGifFrame {
  left: number;
  top: number;
  width: number;
  height: number;
  delayCs: number;
  disposal: number;
  transparentIndex: number | undefined;
  /** One colour-table index per pixel. */
  indices: Uint8Array;
  /** Clear codes found in the LZW stream, including the leading one. */
  clearCodes: number;
}

export interface DecodedGif {
  version: string;
  width: number;
  height: number;
  backgroundIndex: number;
  /** RGB triples of the global colour table. */
  globalColorTable: Uint8Array;
  /** NETSCAPE2.0 repeat count, or undefined without the block. */
  loopCount: number | undefined;
  frames: DecodedGifFrame[];
}

export function decodeGif(bytes: Uint8Array): DecodedGif {
  let position = 0;
  const byte = (): number => {
    if (position >= bytes.length) {
      throw new Error("Unexpected end of GIF data.");
    }
    return bytes[position++];
  };
  const uint16 = (): number => byte() | (byte() << 8);
  const take = (length: number): Uint8Array => {
    if (position + length > bytes.length) {
      throw new Error("Unexpected end of GIF data.");
    }
    position += length;
    return bytes.subarray(position - length, position);
  };
  const subBlocks = (): Uint8Array => {
    const parts: Uint8Array[] = [];
    for (let size = byte(); size !== 0; size = byte()) {
      parts.push(take(size));
    }
    const joined = new Uint8Array(
      parts.reduce((sum, part) => sum + part.length, 0),
    );
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
    }
    return joined;
  };

  const signature = String.fromCharCode(...take(6));
  if (signature !== "GIF89a" && signature !== "GIF87a") {
    throw new Error(`Not a GIF: ${signature}`);
  }
  const width = uint16();
  const height = uint16();
  const packed = byte();
  const backgroundIndex = byte();
  byte(); // pixel aspect ratio
  if ((packed & 0x80) === 0) {
    throw new Error("Expected a global colour table.");
  }
  const globalColorTable = take(3 * (1 << ((packed & 7) + 1)));

  let loopCount: number | undefined;
  let control:
    | {
        delayCs: number;
        disposal: number;
        transparentIndex: number | undefined;
      }
    | undefined;
  const frames: DecodedGifFrame[] = [];
  for (;;) {
    const introducer = byte();
    if (introducer === 0x3b) {
      break;
    }
    if (introducer === 0x21) {
      const label = byte();
      const body = subBlocks();
      if (label === 0xf9) {
        if (body.length !== 4) {
          throw new Error("Graphic control extension must hold 4 bytes.");
        }
        control = {
          disposal: (body[0] >> 2) & 7,
          delayCs: body[1] | (body[2] << 8),
          transparentIndex: body[0] & 1 ? body[3] : undefined,
        };
      } else if (label === 0xff) {
        const identifier = String.fromCharCode(...body.subarray(0, 11));
        if (identifier === "NETSCAPE2.0" && body[11] === 1) {
          loopCount = body[12] | (body[13] << 8);
        }
      }
      continue;
    }
    if (introducer !== 0x2c) {
      throw new Error(
        `Unknown block 0x${introducer.toString(16)} at ${position - 1}.`,
      );
    }
    const left = uint16();
    const top = uint16();
    const frameWidth = uint16();
    const frameHeight = uint16();
    const framePacked = byte();
    if (framePacked & 0xc0) {
      throw new Error("Local colour tables and interlacing are not supported.");
    }
    const minCodeSize = byte();
    const { indices, clearCodes } = lzwDecode(
      subBlocks(),
      minCodeSize,
      frameWidth * frameHeight,
    );
    frames.push({
      left,
      top,
      width: frameWidth,
      height: frameHeight,
      delayCs: control?.delayCs ?? 0,
      disposal: control?.disposal ?? 0,
      transparentIndex: control?.transparentIndex,
      indices,
      clearCodes,
    });
    control = undefined;
  }
  if (position !== bytes.length) {
    throw new Error("Data after the GIF trailer.");
  }
  return {
    version: signature,
    width,
    height,
    backgroundIndex,
    globalColorTable,
    loopCount,
    frames,
  };
}

/** Decodes a GIF LZW code stream, which must end in an end code and hold exactly `pixelCount` indices. */
export function lzwDecode(
  data: Uint8Array,
  minCodeSize: number,
  pixelCount: number,
): { indices: Uint8Array; clearCodes: number } {
  if (minCodeSize < 2 || minCodeSize > 8) {
    throw new Error(`Invalid LZW minimum code size ${minCodeSize}.`);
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
  const output = new Uint8Array(pixelCount);
  let written = 0;
  let codeSize = minCodeSize + 1;
  let nextCode = endCode + 1;
  let previous = -1;
  let clearCodes = 0;
  let position = 0;
  let bitBuffer = 0;
  let bitCount = 0;

  const firstIndex = (code: number): number => {
    let current = code;
    while (prefixes[current] !== -1) {
      current = prefixes[current];
    }
    return suffixes[current];
  };
  const emit = (code: number): void => {
    const length = lengths[code];
    if (written + length > pixelCount) {
      throw new Error("LZW data decodes to more pixels than the image holds.");
    }
    let current = code;
    for (let offset = length - 1; offset >= 0; offset--) {
      output[written + offset] = suffixes[current];
      current = prefixes[current];
    }
    written += length;
  };

  for (;;) {
    while (bitCount < codeSize) {
      if (position >= data.length) {
        throw new Error("LZW data ended without an end code.");
      }
      bitBuffer |= data[position++] << bitCount;
      bitCount += 8;
    }
    const code = bitBuffer & ((1 << codeSize) - 1);
    bitBuffer >>>= codeSize;
    bitCount -= codeSize;

    if (code === clearCode) {
      clearCodes++;
      codeSize = minCodeSize + 1;
      nextCode = endCode + 1;
      previous = -1;
      continue;
    }
    if (code === endCode) {
      break;
    }
    if (clearCodes === 0) {
      throw new Error("LZW data must start with a clear code.");
    }
    if (previous === -1) {
      if (code >= clearCode) {
        throw new Error(
          `First code after a clear must be a literal; got ${code}.`,
        );
      }
      emit(code);
      previous = code;
      continue;
    }
    if (code > nextCode) {
      throw new Error(
        `Invalid LZW code ${code}; next free code is ${nextCode}.`,
      );
    }
    const first = code === nextCode ? firstIndex(previous) : firstIndex(code);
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
  if (written !== pixelCount) {
    throw new Error(
      `LZW data holds ${written} pixels; expected ${pixelCount}.`,
    );
  }
  if (position !== data.length) {
    throw new Error("Bytes left over after the LZW end code.");
  }
  return { indices: output, clearCodes };
}

/** Composites every frame the way a browser shows them, as straight-alpha RGBA snapshots. */
export function renderFrames(gif: DecodedGif): Uint8ClampedArray[] {
  const canvas = new Uint8ClampedArray(gif.width * gif.height * 4);
  return gif.frames.map((frame) => {
    const before = canvas.slice();
    for (let y = 0; y < frame.height; y++) {
      for (let x = 0; x < frame.width; x++) {
        const index = frame.indices[y * frame.width + x];
        if (index === frame.transparentIndex) {
          continue;
        }
        if (index * 3 >= gif.globalColorTable.length) {
          throw new Error(`Index ${index} is outside the colour table.`);
        }
        const offset = ((frame.top + y) * gif.width + frame.left + x) * 4;
        canvas.set(
          gif.globalColorTable.subarray(index * 3, index * 3 + 3),
          offset,
        );
        canvas[offset + 3] = 255;
      }
    }
    const shown = canvas.slice();
    if (frame.disposal === 2) {
      for (let y = 0; y < frame.height; y++) {
        const offset = ((frame.top + y) * gif.width + frame.left) * 4;
        canvas.fill(0, offset, offset + frame.width * 4);
      }
    } else if (frame.disposal === 3) {
      canvas.set(before);
    }
    return shown;
  });
}

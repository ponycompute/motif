import { MotifError } from "@motif/core";
import { unzlibSync } from "fflate";

// Implemented from the PNG specification: https://www.w3.org/TR/png-3/

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** Larger images are refused rather than allocated; no sprite sheet Motif can open needs more. */
const MAX_PIXELS = 4096 * 4096;

const GRAY = 0;
const RGB = 2;
const PALETTE = 3;
const GRAY_ALPHA = 4;
const RGBA = 6;

const CHANNELS: Record<number, number> = {
  [GRAY]: 1,
  [RGB]: 3,
  [PALETTE]: 1,
  [GRAY_ALPHA]: 2,
  [RGBA]: 4,
};
const BIT_DEPTHS: Record<number, number[]> = {
  [GRAY]: [1, 2, 4, 8, 16],
  [RGB]: [8, 16],
  [PALETTE]: [1, 2, 4, 8],
  [GRAY_ALPHA]: [8, 16],
  [RGBA]: [8, 16],
};

/** Adam7 passes: where each pass starts and how far apart its pixels are. */
const ADAM7 = [
  { x: 0, y: 0, dx: 8, dy: 8 },
  { x: 4, y: 0, dx: 8, dy: 8 },
  { x: 0, y: 4, dx: 4, dy: 8 },
  { x: 2, y: 0, dx: 4, dy: 4 },
  { x: 0, y: 2, dx: 2, dy: 4 },
  { x: 1, y: 0, dx: 2, dy: 2 },
  { x: 0, y: 1, dx: 1, dy: 2 },
];

export interface DecodedPng {
  width: number;
  height: number;
  /** Straight-alpha RGBA, 4 bytes per pixel, row-major. */
  rgba: Uint8Array;
  /** An indexed image's own palette, in order, as hex colours; empty for other images. */
  palette: string[];
  /** The file stored 16 bits per channel and `rgba`, which keeps the upper 8, lost detail. */
  reducedDepth: boolean;
  /** The file is an animated PNG; `rgba` is its still image. */
  animated: boolean;
}

interface Header {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlaced: boolean;
}

function notPng(): MotifError {
  return new MotifError("invalid_argument", "This is not a PNG file.");
}

function damaged(): MotifError {
  return new MotifError(
    "invalid_argument",
    "This PNG file is damaged or cut short, so it cannot be read.",
  );
}

function readHeader(data: Uint8Array): Header {
  if (data.length !== 13) {
    throw damaged();
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = view.getUint32(0);
  const height = view.getUint32(4);
  const bitDepth = data[8];
  const colorType = data[9];
  if (!BIT_DEPTHS[colorType]?.includes(bitDepth) || data[12] > 1) {
    throw damaged();
  }
  if (width < 1 || height < 1) {
    throw damaged();
  }
  if (width * height > MAX_PIXELS) {
    throw new MotifError(
      "invalid_argument",
      `This PNG is ${width}x${height} pixels, which is more than Motif opens.`,
    );
  }
  return { width, height, bitDepth, colorType, interlaced: data[12] === 1 };
}

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const fromLeft = Math.abs(estimate - left);
  const fromUp = Math.abs(estimate - up);
  const fromUpLeft = Math.abs(estimate - upLeft);
  if (fromLeft <= fromUp && fromLeft <= fromUpLeft) {
    return left;
  }
  return fromUp <= fromUpLeft ? up : upLeft;
}

/**
 * Undoes the per-scanline filters of one image (or one interlace pass) in place and returns
 * the offset just past it. Each scanline is a filter byte followed by `stride` bytes.
 */
function unfilter(
  data: Uint8Array,
  start: number,
  rows: number,
  stride: number,
  bytesPerPixel: number,
): number {
  let offset = start;
  for (let row = 0; row < rows; row++) {
    if (offset + 1 + stride > data.length) {
      throw damaged();
    }
    const filter = data[offset];
    const line = offset + 1;
    const previous = line - stride - 1;
    for (let index = 0; index < stride; index++) {
      const left =
        index >= bytesPerPixel ? data[line + index - bytesPerPixel] : 0;
      const up = row > 0 ? data[previous + index] : 0;
      const upLeft =
        row > 0 && index >= bytesPerPixel
          ? data[previous + index - bytesPerPixel]
          : 0;
      let predicted: number;
      switch (filter) {
        case 0:
          predicted = 0;
          break;
        case 1:
          predicted = left;
          break;
        case 2:
          predicted = up;
          break;
        case 3:
          predicted = (left + up) >> 1;
          break;
        case 4:
          predicted = paeth(left, up, upLeft);
          break;
        default:
          throw damaged();
      }
      data[line + index] = (data[line + index] + predicted) & 0xff;
    }
    offset += stride + 1;
  }
  return offset;
}

function hex(r: number, g: number, b: number, a: number): string {
  const pair = (value: number) => value.toString(16).padStart(2, "0");
  return `#${pair(r)}${pair(g)}${pair(b)}${a === 255 ? "" : pair(a)}`;
}

/** Decodes a PNG of any colour type, bit depth and interlacing into 8-bit RGBA. */
export function decodePng(bytes: Uint8Array): DecodedPng {
  if (
    bytes.length < SIGNATURE.length ||
    SIGNATURE.some((value, index) => bytes[index] !== value)
  ) {
    throw notPng();
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let header: Header | undefined;
  let paletteBytes: Uint8Array | undefined;
  let transparency: Uint8Array | undefined;
  let animated = false;
  let ended = false;
  const imageData: Uint8Array[] = [];
  for (let offset = SIGNATURE.length; offset + 8 <= bytes.length && !ended; ) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (data.length !== length) {
      throw damaged();
    }
    switch (type) {
      case "IHDR":
        header = readHeader(data);
        break;
      case "PLTE":
        paletteBytes = data;
        break;
      case "tRNS":
        transparency = data;
        break;
      case "acTL":
        animated = true;
        break;
      case "IDAT":
        imageData.push(data);
        break;
      case "IEND":
        ended = true;
        break;
      default:
        break;
    }
    // Length, type, data and a CRC, which is not checked: a wrong one still decodes.
    offset += 12 + length;
  }
  if (!header || imageData.length === 0) {
    throw damaged();
  }

  const { width, height, bitDepth, colorType, interlaced } = header;
  const channels = CHANNELS[colorType];
  const bitsPerPixel = channels * bitDepth;
  const bytesPerPixel = Math.max(1, bitsPerPixel / 8);
  const strideOf = (pixels: number) => Math.ceil((pixels * bitsPerPixel) / 8);
  const passes = interlaced
    ? ADAM7.map((pass) => ({
        ...pass,
        columns: Math.ceil((width - pass.x) / pass.dx),
        rows: Math.ceil((height - pass.y) / pass.dy),
      })).filter((pass) => pass.columns > 0 && pass.rows > 0)
    : [{ x: 0, y: 0, dx: 1, dy: 1, columns: width, rows: height }];
  const expected = passes.reduce(
    (total, pass) => total + (strideOf(pass.columns) + 1) * pass.rows,
    0,
  );

  const compressed = new Uint8Array(
    imageData.reduce((total, part) => total + part.length, 0),
  );
  let at = 0;
  for (const part of imageData) {
    compressed.set(part, at);
    at += part.length;
  }
  let data: Uint8Array;
  try {
    data = unzlibSync(compressed);
  } catch {
    throw damaged();
  }
  if (data.length < expected) {
    throw damaged();
  }

  const palette: [number, number, number, number][] = [];
  if (colorType === PALETTE) {
    if (!paletteBytes) {
      throw damaged();
    }
    for (let index = 0; index + 2 < paletteBytes.length; index += 3) {
      palette.push([
        paletteBytes[index],
        paletteBytes[index + 1],
        paletteBytes[index + 2],
        transparency?.[index / 3] ?? 255,
      ]);
    }
  }
  // Grey and RGB images can name one colour, in the file's own bit depth, as transparent.
  const maxSample = (1 << bitDepth) - 1;
  const keyed =
    transparency &&
    (colorType === GRAY || colorType === RGB) &&
    transparency.length >= channels * 2
      ? Array.from(
          { length: channels },
          (_, channel) =>
            ((transparency[channel * 2] << 8) | transparency[channel * 2 + 1]) &
            maxSample,
        )
      : undefined;
  const gray = colorType === GRAY || colorType === GRAY_ALPHA;
  const alphaChannel =
    colorType === GRAY_ALPHA ? 1 : colorType === RGBA ? 3 : -1;

  const rgba = new Uint8Array(width * height * 4);
  const samples = new Array<number>(channels).fill(0);
  let reducedDepth = false;
  const toByte = (value: number): number => {
    if (bitDepth === 8) {
      return value;
    }
    if (bitDepth === 16) {
      reducedDepth ||= (value >> 8) * 257 !== value;
      return value >> 8;
    }
    return Math.round((value * 255) / maxSample);
  };
  let offset = 0;
  for (const pass of passes) {
    const stride = strideOf(pass.columns);
    const next = unfilter(data, offset, pass.rows, stride, bytesPerPixel);
    for (let row = 0; row < pass.rows; row++) {
      const line = offset + row * (stride + 1) + 1;
      const targetRow = ((pass.y + row * pass.dy) * width + pass.x) * 4;
      for (let column = 0; column < pass.columns; column++) {
        for (let channel = 0; channel < channels; channel++) {
          const sample = column * channels + channel;
          if (bitDepth === 8) {
            samples[channel] = data[line + sample];
          } else if (bitDepth === 16) {
            samples[channel] =
              (data[line + sample * 2] << 8) | data[line + sample * 2 + 1];
          } else {
            const bit = sample * bitDepth;
            samples[channel] =
              (data[line + (bit >> 3)] >> (8 - bitDepth - (bit & 7))) &
              maxSample;
          }
        }
        const target = targetRow + column * pass.dx * 4;
        if (colorType === PALETTE) {
          const color = palette[samples[0]];
          // An index past the end of the palette has no colour, so it shows nothing.
          if (color) {
            rgba.set(color, target);
          }
          continue;
        }
        rgba[target] = toByte(samples[0]);
        rgba[target + 1] = toByte(samples[gray ? 0 : 1]);
        rgba[target + 2] = toByte(samples[gray ? 0 : 2]);
        if (alphaChannel >= 0) {
          rgba[target + 3] = toByte(samples[alphaChannel]);
        } else {
          const isKey = keyed?.every(
            (value, channel) => value === samples[channel],
          );
          rgba[target + 3] = isKey ? 0 : 255;
        }
      }
    }
    offset = next;
  }

  return {
    width,
    height,
    rgba,
    palette: palette.map(([r, g, b, a]) => hex(r, g, b, a)),
    reducedDepth,
    animated,
  };
}

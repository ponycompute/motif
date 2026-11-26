/** Frames reduced to one shared palette of at most 256 entries. */
export interface IndexedFrames {
  /** Palette entries as 0xrrggbb; the transparent entry, if any, is black. */
  colors: number[];
  /** The entry that stands for alpha < 128, or undefined when no pixel is transparent. */
  transparentIndex: number | undefined;
  /** One palette index per pixel, for each frame. */
  indices: Uint8Array[];
}

const OPAQUE_THRESHOLD = 128;
const MAX_ENTRIES = 256;
const TRANSPARENT_INDEX = 0;

/**
 * Builds one palette for straight-alpha RGBA frames: the exact colours used when they fit,
 * otherwise a median-cut reduction with each colour mapped to its nearest entry.
 */
export function indexFrames(
  frames: readonly Uint8ClampedArray[],
): IndexedFrames {
  const histogram = new Map<number, number>();
  let hasTransparent = false;
  for (const rgba of frames) {
    for (let offset = 0; offset < rgba.length; offset += 4) {
      if (rgba[offset + 3] < OPAQUE_THRESHOLD) {
        hasTransparent = true;
        continue;
      }
      const color = packRgb(rgba, offset);
      histogram.set(color, (histogram.get(color) ?? 0) + 1);
    }
  }

  const firstOpaque = hasTransparent ? TRANSPARENT_INDEX + 1 : 0;
  const capacity = MAX_ENTRIES - firstOpaque;
  const opaqueColors =
    histogram.size <= capacity
      ? [...histogram.keys()]
      : medianCut(histogram, capacity);
  const lookup = new Map<number, number>();
  for (const color of histogram.keys()) {
    lookup.set(color, firstOpaque + nearestIndex(opaqueColors, color));
  }

  const indices = frames.map((rgba) => {
    const frameIndices = new Uint8Array(rgba.length / 4);
    for (let pixel = 0; pixel < frameIndices.length; pixel++) {
      const offset = pixel * 4;
      frameIndices[pixel] =
        rgba[offset + 3] < OPAQUE_THRESHOLD
          ? TRANSPARENT_INDEX
          : (lookup.get(packRgb(rgba, offset)) as number);
    }
    return frameIndices;
  });

  return {
    colors: hasTransparent ? [0, ...opaqueColors] : opaqueColors,
    transparentIndex: hasTransparent ? TRANSPARENT_INDEX : undefined,
    indices,
  };
}

function packRgb(rgba: Uint8ClampedArray, offset: number): number {
  return (rgba[offset] << 16) | (rgba[offset + 1] << 8) | rgba[offset + 2];
}

function channel(color: number, shift: number): number {
  return (color >> shift) & 0xff;
}

const CHANNEL_SHIFTS = [16, 8, 0];

interface Box {
  colors: number[];
  /** Shift of the channel with the widest spread, and that spread. */
  shift: number;
  range: number;
}

function makeBox(colors: number[]): Box {
  let best = { shift: 16, range: -1 };
  for (const shift of CHANNEL_SHIFTS) {
    let min = 255;
    let max = 0;
    for (const color of colors) {
      const value = channel(color, shift);
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    if (max - min > best.range) {
      best = { shift, range: max - min };
    }
  }
  return { colors, ...best };
}

/** Splits the widest box at its pixel-weighted median until there are `maxColors` boxes. */
function medianCut(
  histogram: Map<number, number>,
  maxColors: number,
): number[] {
  const boxes = [makeBox([...histogram.keys()])];
  while (boxes.length < maxColors) {
    let widest = 0;
    for (let index = 1; index < boxes.length; index++) {
      if (boxes[index].range > boxes[widest].range) {
        widest = index;
      }
    }
    const box = boxes[widest];
    const weights = new Array<number>(256).fill(0);
    let total = 0;
    let min = 255;
    let max = 0;
    for (const color of box.colors) {
      const value = channel(color, box.shift);
      const count = histogram.get(color) as number;
      weights[value] += count;
      total += count;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    let median = min;
    for (let seen = weights[min]; seen * 2 < total; seen += weights[median]) {
      median++;
    }
    // Keep both halves non-empty: the low half always holds `min`, the high half `max`.
    const split = Math.min(median, max - 1);
    const low: number[] = [];
    const high: number[] = [];
    for (const color of box.colors) {
      (channel(color, box.shift) <= split ? low : high).push(color);
    }
    boxes.splice(widest, 1, makeBox(low), makeBox(high));
  }
  return boxes.map((box) => averageColor(box.colors, histogram));
}

function averageColor(
  colors: number[],
  histogram: Map<number, number>,
): number {
  let red = 0;
  let green = 0;
  let blue = 0;
  let total = 0;
  for (const color of colors) {
    const count = histogram.get(color) as number;
    red += channel(color, 16) * count;
    green += channel(color, 8) * count;
    blue += channel(color, 0) * count;
    total += count;
  }
  return (
    (Math.round(red / total) << 16) |
    (Math.round(green / total) << 8) |
    Math.round(blue / total)
  );
}

function nearestIndex(palette: number[], color: number): number {
  const red = channel(color, 16);
  const green = channel(color, 8);
  const blue = channel(color, 0);
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < palette.length; index++) {
    const candidate = palette[index];
    const distance =
      (channel(candidate, 16) - red) ** 2 +
      (channel(candidate, 8) - green) ** 2 +
      (channel(candidate, 0) - blue) ** 2;
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

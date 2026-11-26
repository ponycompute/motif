/** An RGBA colour packed as 0xRRGGBBAA. */
export type ColorKey = number;

export function packColor(
  r: number,
  g: number,
  b: number,
  a: number,
): ColorKey {
  return ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
}

export function channel(color: ColorKey, index: number): number {
  return (color >>> (24 - index * 8)) & 0xff;
}

export interface Quantized {
  palette: ColorKey[];
  /** `assignment[i]` is the palette index that `colors[i]` maps to. */
  assignment: Uint16Array;
}

interface Box {
  /** Indices into the colour list. */
  members: number[];
  weight: number;
  /** Channel with the widest spread, and that spread. */
  axis: number;
  spread: number;
}

/**
 * Median cut over RGBA, weighted by how many pixels use each colour. Deterministic for a given
 * input: ties are broken by colour value, never by iteration order of a hash map.
 */
export function quantize(
  colors: ColorKey[],
  weights: number[],
  maxColors: number,
): Quantized {
  const makeBox = (members: number[]): Box => {
    let axis = 0;
    let spread = -1;
    let weight = 0;
    for (const member of members) {
      weight += weights[member];
    }
    for (let index = 0; index < 4; index++) {
      let low = 255;
      let high = 0;
      for (const member of members) {
        const value = channel(colors[member], index);
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
      if (high - low > spread) {
        spread = high - low;
        axis = index;
      }
    }
    return { members, weight, axis, spread };
  };

  const boxes = [makeBox(colors.map((_, index) => index))];
  while (boxes.length < maxColors) {
    let target = -1;
    for (let index = 0; index < boxes.length; index++) {
      const box = boxes[index];
      if (box.spread > 0 && (target < 0 || box.spread > boxes[target].spread)) {
        target = index;
      }
    }
    if (target < 0) {
      break;
    }
    const { members, axis, weight } = boxes[target];
    members.sort(
      (left, right) =>
        channel(colors[left], axis) - channel(colors[right], axis) ||
        colors[left] - colors[right],
    );
    let split = 1;
    let running = weights[members[0]];
    while (split < members.length - 1 && running * 2 < weight) {
      running += weights[members[split]];
      split++;
    }
    boxes.splice(
      target,
      1,
      makeBox(members.slice(0, split)),
      makeBox(members.slice(split)),
    );
  }

  const palette: ColorKey[] = [];
  const assignment = new Uint16Array(colors.length);
  for (const box of boxes) {
    const sums = [0, 0, 0, 0];
    for (const member of box.members) {
      for (let index = 0; index < 4; index++) {
        sums[index] += channel(colors[member], index) * weights[member];
      }
      assignment[member] = palette.length;
    }
    const [r, g, b, a] = sums.map((sum) => Math.round(sum / box.weight));
    palette.push(packColor(r, g, b, a));
  }
  return { palette, assignment };
}

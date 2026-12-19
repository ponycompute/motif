import { MotifError } from "@motif/core";
import {
  type ColorKey,
  channel,
  packColor,
  quantize,
} from "../import/quantize";

/**
 * Recovers true-resolution pixel art from an image that only looks like it: an AI-generated
 * picture, or an upscaled screenshot, where each art pixel covers a block of screen pixels that
 * is not quite square, not quite aligned and full of noise.
 *
 * The approach follows proper-pixel-art (https://github.com/KennethJAllen/proper-pixel-art,
 * MIT): find the grid from where colour changes pile up, then give each cell one colour. It is
 * written afresh without OpenCV. Colour changes between neighbouring columns (and rows) are summed
 * into a profile that peaks at pixel boundaries; the grid is the spacing and offset whose lines
 * land on the strongest peaks; each line is then nudged onto its nearest peak, since generated
 * grids drift.
 */

export interface RgbaImage {
  width: number;
  height: number;
  /** Straight-alpha RGBA, 4 bytes a pixel, row-major. */
  rgba: Uint8Array;
}

export interface GridRestoreOptions {
  /** Screen pixels per art pixel, when known. The grid's offset is still found. */
  pixelSize?: number;
  /** The art's resolution, when known. Wins over `pixelSize`. Both or neither. */
  targetWidth?: number;
  targetHeight?: number;
  /** Most colours to keep after similar ones are merged. */
  maxColors?: number;
  /**
   * Makes the background see-through: the colour that fills most of the art's edge, wherever it
   * reaches the edge. The same colour enclosed inside the art (the whites of an eye) stays. A
   * painted grey checkerboard (a fake "transparent" background) is cleared too.
   */
  transparentBackground?: boolean;
  /**
   * Cuts off rows and columns at the edges that are wholly transparent. On unless the art's
   * resolution is given, which is then kept exactly.
   */
  trim?: boolean;
}

export interface GridRestoreResult {
  image: RgbaImage;
  /** Screen pixels per art pixel that the grid uses (the mean of both axes). */
  pixelSize: number;
  /**
   * How sharply the grid's lines stand out from the middles of its cells, from 0 (no grid at
   * all) to 1 (every change in colour falls on a line).
   */
  confidence: number;
  /** Distinct opaque colours in the result. */
  colors: number;
  /**
   * The background made transparent, when there was one: its colour as #rrggbb, or
   * "checkerboard" for a painted transparency checkerboard.
   */
  background?: string;
}

export const DEFAULT_RESTORE_MAX_COLORS = 32;
/** Below this, without a size to go on, the image is taken to have no grid. */
export const MIN_RESTORE_CONFIDENCE = 0.1;
/** The smallest spacing searched; a grid finer than this is already pixel art. */
const MIN_PIXEL_SIZE = 2;
/** The most screen pixels a line is looked for away from its place in an even grid. */
const MAX_DRIFT = 3;
/** The first repeat that reaches this share of the strongest one is taken as one cell. */
const FIRST_PEAK_SHARE = 0.5;
/** A further repeat must reach this share of the strongest to refine the spacing. */
const REPEAT_SHARE = 0.3;
/** Colours closer than this (Euclidean, in RGB) are one colour with noise on it. */
const MERGE_DISTANCE = 20;
/** Alpha below half becomes fully transparent; anything else fully opaque. */
function binarizeAlpha(image: RgbaImage): Uint8Array {
  const rgba = new Uint8Array(image.rgba);
  for (let offset = 0; offset < rgba.length; offset += 4) {
    if (rgba[offset + 3] < 128) {
      rgba[offset] = 0;
      rgba[offset + 1] = 0;
      rgba[offset + 2] = 0;
      rgba[offset + 3] = 0;
    } else {
      rgba[offset + 3] = 255;
    }
  }
  return rgba;
}

function pixelDifference(rgba: Uint8Array, a: number, b: number): number {
  return (
    Math.abs(rgba[a] - rgba[b]) +
    Math.abs(rgba[a + 1] - rgba[b + 1]) +
    Math.abs(rgba[a + 2] - rgba[b + 2]) +
    Math.abs(rgba[a + 3] - rgba[b + 3])
  );
}

/**
 * `columns[x]` sums how much colour changes between screen columns x-1 and x, over every row:
 * the strength of a vertical line at x. Entries 0 and `width` (the image's edges) are 0.
 * `rows` is the same across rows.
 */
export function boundaryProfiles(
  rgba: Uint8Array,
  width: number,
  height: number,
): { columns: Float64Array; rows: Float64Array } {
  const columns = new Float64Array(width + 1);
  const rows = new Float64Array(height + 1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (x > 0) {
        columns[x] += pixelDifference(rgba, offset - 4, offset);
      }
      if (y > 0) {
        rows[y] += pixelDifference(rgba, offset - width * 4, offset);
      }
    }
  }
  return { columns, rows };
}

interface AxisFit {
  offset: number;
  /** Mean profile strength on the grid's lines, as a share of the profile's own mean. */
  line: number;
  /**
   * The strongest the same comb gets when shifted at least a quarter cell off the lines, as the
   * same share. Low for the true grid, whose shifted lines all land in cell middles; as high as
   * `line` for a grid a few times too coarse, whose shifted lines land on the true ones.
   */
  middle: number;
}

function meanInside(profile: Float64Array): number {
  let sum = 0;
  for (let index = 1; index < profile.length - 1; index++) {
    sum += profile[index];
  }
  return profile.length > 2 ? sum / (profile.length - 2) : 0;
}

/**
 * Mean of the profile at offset + k·spacing, over the positions inside the image. Each position
 * takes the strongest boundary within `reach` of it, since a generated grid's lines drift.
 */
function combMean(
  profile: Float64Array,
  spacing: number,
  offset: number,
  reach: number,
): number {
  const end = profile.length - 1;
  let sum = 0;
  let count = 0;
  for (let position = offset; position < end; position += spacing) {
    const index = Math.round(position);
    if (index < 1 || index >= end) {
      continue;
    }
    let strongest = profile[index];
    for (let near = 1; near <= reach; near++) {
      if (index - near >= 1) {
        strongest = Math.max(strongest, profile[index - near]);
      }
      if (index + near < end) {
        strongest = Math.max(strongest, profile[index + near]);
      }
    }
    sum += strongest;
    count++;
  }
  return count > 0 ? sum / count : 0;
}

/**
 * How far a line may drift from its place in an even grid: about a seventh of a cell, but never
 * more than a few screen pixels. A wider reach would let a coarse grid find some true line near
 * every one of its own, and score as if it were right.
 */
function driftReach(spacing: number): number {
  return Math.min(MAX_DRIFT, Math.floor(spacing * 0.15));
}

/** The offset whose lines, `spacing` apart, land on the strongest boundaries. */
function fitAxis(profile: Float64Array, spacing: number): AxisFit {
  const mean = meanInside(profile) || 1;
  const step = spacing < 4 ? 0.25 : 0.5;
  const reach = driftReach(spacing);
  let best: AxisFit = { offset: 0, line: 0, middle: 0 };
  for (let offset = 0; offset < spacing; offset += step) {
    const line = combMean(profile, spacing, offset, reach) / mean;
    if (line > best.line) {
      best = { offset, line, middle: 0 };
    }
  }
  for (let shift = spacing / 4; shift <= (spacing * 3) / 4; shift += step) {
    const between =
      combMean(profile, spacing, (best.offset + shift) % spacing, reach) / mean;
    best.middle = Math.max(best.middle, between);
  }
  return best;
}

interface GridFit {
  spacing: number;
  columns: AxisFit;
  rows: AxisFit;
  score: number;
}

function fitGrid(
  columns: Float64Array,
  rows: Float64Array,
  spacing: number,
): GridFit {
  const columnFit = fitAxis(columns, spacing);
  const rowFit = fitAxis(rows, spacing);
  return {
    spacing,
    columns: columnFit,
    rows: rowFit,
    // Lines that stand out from what lies between them: a finer grid dilutes its lines with
    // cell middles, and a coarser one finds true lines between its own.
    score:
      (columnFit.line - columnFit.middle + rowFit.line - rowFit.middle) / 2,
  };
}

/** The best spacing within `low..high`, searched at `step`. */
function searchSpacing(
  columns: Float64Array,
  rows: Float64Array,
  low: number,
  high: number,
  step: number,
): GridFit {
  let best = fitGrid(columns, rows, low);
  for (let spacing = low + step; spacing <= high; spacing += step) {
    const fit = fitGrid(columns, rows, spacing);
    if (fit.score > best.score) {
      best = fit;
    }
  }
  return best;
}

/**
 * How alike the profile is to itself shifted by each lag, from -1 to 1. Each entry first takes
 * the strongest of its neighbours, so lines that drift by a pixel still line up.
 */
function autocorrelation(profile: Float64Array, maxLag: number): Float64Array {
  const end = profile.length - 1;
  const values = new Float64Array(Math.max(0, end - 1));
  for (let index = 1; index < end; index++) {
    values[index - 1] = Math.max(
      profile[index],
      index > 1 ? profile[index - 1] : 0,
      index < end - 1 ? profile[index + 1] : 0,
    );
  }
  let mean = 0;
  for (const value of values) {
    mean += value;
  }
  mean /= values.length || 1;
  let energy = 0;
  for (let index = 0; index < values.length; index++) {
    values[index] -= mean;
    energy += values[index] * values[index];
  }
  const result = new Float64Array(maxLag + 1);
  if (energy === 0) {
    return result;
  }
  for (let lag = 0; lag <= maxLag && lag < values.length; lag++) {
    let sum = 0;
    for (let index = 0; index + lag < values.length; index++) {
      sum += values[index] * values[index + lag];
    }
    // Scaled up for the overlap a lag loses, so long lags are not unfairly small.
    result[lag] = (sum / energy) * (values.length / (values.length - lag));
  }
  return result;
}

/** A local peak's position to a fraction of a lag, from the parabola through it. */
function peakPosition(curve: Float64Array, lag: number): number {
  if (lag <= 0 || lag >= curve.length - 1) {
    return lag;
  }
  const before = curve[lag - 1];
  const at = curve[lag];
  const after = curve[lag + 1];
  const bend = before - 2 * at + after;
  return bend < 0 ? lag + (0.5 * (before - after)) / bend : lag;
}

function isPeak(curve: Float64Array, lag: number): boolean {
  return (
    lag >= 1 &&
    lag < curve.length - 1 &&
    curve[lag] > 0 &&
    curve[lag] >= curve[lag - 1] &&
    curve[lag] >= curve[lag + 1]
  );
}

/**
 * Estimates the spacing of square pixels. A grid repeats, so its profile looks most like itself
 * shifted by one cell, and again by two, three, and so on. The first lag that does nearly as well
 * as the best is one cell; its multiples, found further out, pin down the fraction of a pixel.
 * A short search around that settles the spacing and the offset together.
 */
function estimateGrid(
  columns: Float64Array,
  rows: Float64Array,
  width: number,
  height: number,
): GridFit {
  // At least four cells along the shorter side, so that repeats can be seen.
  const maxLag = Math.max(
    MIN_PIXEL_SIZE + 1,
    Math.floor(Math.min(width, height) / 4),
  );
  const fromColumns = autocorrelation(columns, maxLag);
  const fromRows = autocorrelation(rows, maxLag);
  const curve = new Float64Array(maxLag + 1);
  for (let lag = 0; lag <= maxLag; lag++) {
    curve[lag] = (fromColumns[lag] + fromRows[lag]) / 2;
  }
  let strongest = 0;
  for (let lag = MIN_PIXEL_SIZE; lag < maxLag; lag++) {
    if (isPeak(curve, lag)) {
      strongest = Math.max(strongest, curve[lag]);
    }
  }
  let first = 0;
  for (let lag = MIN_PIXEL_SIZE; lag < maxLag && first === 0; lag++) {
    if (isPeak(curve, lag) && curve[lag] >= strongest * FIRST_PEAK_SHARE) {
      first = lag;
    }
  }
  if (first === 0) {
    return searchSpacing(columns, rows, MIN_PIXEL_SIZE, maxLag, 0.25);
  }
  let spacing = peakPosition(curve, first);
  // The furthest clear repeat measures the spacing most finely.
  for (let multiple = 2; spacing * multiple < maxLag - 1; multiple++) {
    const expected = Math.round(spacing * multiple);
    // The first peak can sit a pixel or two off when lines drift, and the error grows with
    // each multiple, so look wider than that.
    const reach = Math.max(2, Math.round(spacing / 4));
    let found = -1;
    for (let lag = expected - reach; lag <= expected + reach; lag++) {
      if (isPeak(curve, lag) && (found < 0 || curve[lag] > curve[found])) {
        found = lag;
      }
    }
    if (found < 0 || curve[found] < strongest * REPEAT_SHARE) {
      break;
    }
    spacing = peakPosition(curve, found) / multiple;
  }
  const window = Math.max(0.1, spacing * 0.03);
  return searchSpacing(
    columns,
    rows,
    Math.max(MIN_PIXEL_SIZE, spacing - window),
    spacing + window,
    window / 10,
  );
}

function confidenceOf(fit: AxisFit): number {
  if (fit.line <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, 1 - fit.middle / fit.line));
}

/** Moves a line onto the strongest boundary within a quarter cell of it. */
function snap(
  profile: Float64Array,
  position: number,
  spacing: number,
): number {
  const end = profile.length - 1;
  const reach = Math.max(1, Math.floor(spacing / 4));
  const centre = Math.round(position);
  let best = Math.min(end - 1, Math.max(1, centre));
  for (
    let index = Math.max(1, centre - reach);
    index <= Math.min(end - 1, centre + reach);
    index++
  ) {
    if (
      profile[index] > profile[best] ||
      (profile[index] === profile[best] &&
        Math.abs(index - position) < Math.abs(best - position))
    ) {
      best = index;
    }
  }
  return best;
}

/**
 * The grid's lines along one axis, edges included. A sliver thinner than half a cell at either
 * edge is left out rather than merged into its neighbour, which would mix two art pixels.
 */
function axisLines(
  profile: Float64Array,
  spacing: number,
  offset: number,
): number[] {
  const end = profile.length - 1;
  const snapped: number[] = [];
  for (let position = offset; position < end; position += spacing) {
    if (position < 0.5) {
      continue;
    }
    const line = snap(profile, position, spacing);
    if (
      snapped.length === 0 ||
      line - snapped[snapped.length - 1] >= spacing / 2
    ) {
      snapped.push(line);
    }
  }
  const lines = snapped.filter((line) => line > 0 && line < end);
  if (lines.length === 0 || lines[0] >= spacing / 2) {
    lines.unshift(0);
  }
  if (end - lines[lines.length - 1] >= spacing / 2) {
    lines.push(end);
  }
  return lines.length >= 2 ? lines : [0, end];
}

/** Exactly `count` cells: lines evenly spaced from edge to edge, each snapped. */
function evenLines(profile: Float64Array, count: number): number[] {
  const end = profile.length - 1;
  const spacing = end / count;
  const lines = [0];
  for (let index = 1; index < count; index++) {
    const line = snap(profile, index * spacing, spacing);
    lines.push(Math.max(lines[index - 1] + 1, line));
  }
  lines.push(end);
  return lines;
}

/**
 * One colour for a cell: transparent when most of it is, else the commonest colour of its inner
 * part (edges are where generated images blur), averaged over the pixels that share it.
 */
function cellColor(
  rgba: Uint8Array,
  width: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
): ColorKey | undefined {
  const insetX = Math.floor((right - left) * 0.2);
  const insetY = Math.floor((bottom - top) * 0.2);
  const x0 = left + insetX;
  const x1 = Math.max(x0 + 1, right - insetX);
  const y0 = top + insetY;
  const y1 = Math.max(y0 + 1, bottom - insetY);
  const bins = new Map<number, [number, number, number, number]>();
  let total = 0;
  let opaque = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const offset = (y * width + x) * 4;
      total++;
      if (rgba[offset + 3] === 0) {
        continue;
      }
      opaque++;
      const r = rgba[offset];
      const g = rgba[offset + 1];
      const b = rgba[offset + 2];
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bin = bins.get(key);
      if (bin) {
        bin[0]++;
        bin[1] += r;
        bin[2] += g;
        bin[3] += b;
      } else {
        bins.set(key, [1, r, g, b]);
      }
    }
  }
  if (opaque * 2 < total) {
    return undefined;
  }
  let best: [number, number, number, number] | undefined;
  let bestKey = 0;
  for (const [key, bin] of bins) {
    if (!best || bin[0] > best[0] || (bin[0] === best[0] && key < bestKey)) {
      best = bin;
      bestKey = key;
    }
  }
  if (!best) {
    return undefined;
  }
  const [count, r, g, b] = best;
  return packColor(
    Math.round(r / count),
    Math.round(g / count),
    Math.round(b / count),
    255,
  );
}

function distanceSquared(left: ColorKey, right: ColorKey): number {
  let sum = 0;
  for (let index = 0; index < 3; index++) {
    const difference = channel(left, index) - channel(right, index);
    sum += difference * difference;
  }
  return sum;
}

/**
 * Folds near-identical colours together (commonest first, so a flat area keeps its main shade),
 * then median-cuts what is left down to `maxColors`. Returns where each colour goes.
 */
function mergeColors(
  counts: Map<ColorKey, number>,
  maxColors: number,
): Map<ColorKey, ColorKey> {
  const ordered = [...counts.entries()].sort(
    (left, right) => right[1] - left[1] || left[0] - right[0],
  );
  const representatives: ColorKey[] = [];
  const weights: number[] = [];
  const toRepresentative = new Map<ColorKey, number>();
  const limit = MERGE_DISTANCE * MERGE_DISTANCE;
  for (const [color, count] of ordered) {
    let found = -1;
    for (let index = 0; index < representatives.length; index++) {
      if (distanceSquared(color, representatives[index]) <= limit) {
        found = index;
        break;
      }
    }
    if (found < 0) {
      found = representatives.length;
      representatives.push(color);
      weights.push(0);
    }
    weights[found] += count;
    toRepresentative.set(color, found);
  }
  let finalColors = representatives;
  let assignment = representatives.map((_, index) => index);
  if (representatives.length > maxColors) {
    const quantized = quantize(representatives, weights, maxColors);
    finalColors = quantized.palette;
    assignment = [...quantized.assignment];
  }
  const mapping = new Map<ColorKey, ColorKey>();
  for (const [color, representative] of toRepresentative) {
    mapping.set(color, finalColors[assignment[representative]]);
  }
  return mapping;
}

function checkSize(
  name: string,
  value: number | undefined,
  limit: number,
): void {
  if (
    value !== undefined &&
    (!Number.isFinite(value) || value <= 0 || value > limit)
  ) {
    throw new MotifError(
      "invalid_argument",
      `${name} must be a number above 0 and at most ${limit}; got ${value}.`,
    );
  }
}

export interface GridRestoreFramesResult {
  /** The frames restored, in order, all the same size. */
  images: RgbaImage[];
  pixelSize: number;
  confidence: number;
  colors: number;
  background?: string;
}

/** Finds the image's pixel grid and redraws it with one pixel per cell. */
export function restorePixelGrid(
  image: RgbaImage,
  options: GridRestoreOptions = {},
): GridRestoreResult {
  const { images, ...rest } = restorePixelGrids([image], options);
  return { image: images[0], ...rest };
}

/**
 * Restores frames of one animation, all the same size, on one shared grid and palette: the grid
 * is found from every frame's boundaries at once, colours are merged across all frames, and the
 * trim keeps the box that holds every frame's art.
 */
export function restorePixelGrids(
  frames: RgbaImage[],
  options: GridRestoreOptions = {},
): GridRestoreFramesResult {
  if (frames.length === 0) {
    throw new MotifError("invalid_argument", "There are no frames to restore.");
  }
  const { width, height } = frames[0];
  for (const image of frames) {
    if (image.width !== width || image.height !== height) {
      throw new MotifError(
        "invalid_argument",
        `Every frame must be ${width}x${height}; one is ${image.width}x${image.height}.`,
      );
    }
    if (image.rgba.length !== width * height * 4) {
      throw new RangeError(
        `A ${width}x${height} image needs ${width * height * 4} bytes; got ${image.rgba.length}.`,
      );
    }
  }
  if (width < 4 || height < 4) {
    throw new MotifError(
      "invalid_argument",
      `This image is ${width}x${height} pixels, too small to hold a pixel grid.`,
    );
  }
  const { targetWidth, targetHeight, pixelSize } = options;
  const maxColors = options.maxColors ?? DEFAULT_RESTORE_MAX_COLORS;
  if ((targetWidth === undefined) !== (targetHeight === undefined)) {
    throw new MotifError(
      "invalid_argument",
      "Give both targetWidth and targetHeight, or neither.",
    );
  }
  checkSize("targetWidth", targetWidth, width);
  checkSize("targetHeight", targetHeight, height);
  checkSize("pixelSize", pixelSize, Math.min(width, height));
  if (!Number.isInteger(maxColors) || maxColors < 1 || maxColors > 255) {
    throw new MotifError(
      "invalid_argument",
      `maxColors must be a whole number from 1 to 255; got ${maxColors}.`,
    );
  }

  const pixels = frames.map((image) => binarizeAlpha(image));
  const checkerboard = options.transparentBackground
    ? clearCheckerboard(pixels, width, height)
    : false;
  const columns = new Float64Array(width + 1);
  const rows = new Float64Array(height + 1);
  for (const rgba of pixels) {
    const profiles = boundaryProfiles(rgba, width, height);
    for (let index = 0; index <= width; index++) {
      columns[index] += profiles.columns[index];
    }
    for (let index = 0; index <= height; index++) {
      rows[index] += profiles.rows[index];
    }
  }

  let columnLines: number[];
  let rowLines: number[];
  let confidence: number;
  if (targetWidth !== undefined && targetHeight !== undefined) {
    const columnCount = Math.round(targetWidth);
    const rowCount = Math.round(targetHeight);
    columnLines = evenLines(columns, columnCount);
    rowLines = evenLines(rows, rowCount);
    confidence =
      (confidenceOf(fitAxis(columns, width / columnCount)) +
        confidenceOf(fitAxis(rows, height / rowCount))) /
      2;
  } else {
    const fit =
      pixelSize !== undefined
        ? fitGrid(columns, rows, pixelSize)
        : estimateGrid(columns, rows, width, height);
    confidence = (confidenceOf(fit.columns) + confidenceOf(fit.rows)) / 2;
    if (pixelSize === undefined && confidence < MIN_RESTORE_CONFIDENCE) {
      throw new MotifError(
        "invalid_argument",
        `No pixel grid stands out in this image (confidence ${confidence.toFixed(2)}). If it is pixel art, give the size of one art pixel (pixelSize) or the art's resolution (targetWidth and targetHeight).`,
      );
    }
    columnLines = axisLines(columns, fit.spacing, fit.columns.offset);
    rowLines = axisLines(rows, fit.spacing, fit.rows.offset);
  }

  const outWidth = columnLines.length - 1;
  const outHeight = rowLines.length - 1;
  const counts = new Map<ColorKey, number>();
  const cellFrames = pixels.map((rgba) => {
    const cells: (ColorKey | undefined)[] = new Array(outWidth * outHeight);
    for (let row = 0; row < outHeight; row++) {
      for (let column = 0; column < outWidth; column++) {
        const color = cellColor(
          rgba,
          width,
          columnLines[column],
          rowLines[row],
          columnLines[column + 1],
          rowLines[row + 1],
        );
        cells[row * outWidth + column] = color;
        if (color !== undefined) {
          counts.set(color, (counts.get(color) ?? 0) + 1);
        }
      }
    }
    return cells;
  });

  const mapping = mergeColors(counts, maxColors);
  const merged = cellFrames.map((cells) =>
    cells.map((color) =>
      color === undefined ? undefined : (mapping.get(color) ?? color),
    ),
  );
  const background =
    options.transparentBackground && !checkerboard
      ? pickBackground(merged, outWidth, outHeight)
      : undefined;
  if (background !== undefined) {
    for (const cells of merged) {
      floodBackground(cells, outWidth, outHeight, background);
    }
  }
  const trim =
    options.trim ?? (targetWidth === undefined && targetHeight === undefined);
  const bounds = trim
    ? opaqueBounds(merged, outWidth, outHeight)
    : { left: 0, top: 0, right: outWidth, bottom: outHeight };
  const finalWidth = Math.max(1, bounds.right - bounds.left);
  const finalHeight = Math.max(1, bounds.bottom - bounds.top);
  const used = new Set<ColorKey>();
  const images = merged.map((cells) => {
    const output = new Uint8Array(finalWidth * finalHeight * 4);
    for (let row = 0; row < finalHeight; row++) {
      for (let column = 0; column < finalWidth; column++) {
        const color =
          cells[(row + bounds.top) * outWidth + column + bounds.left];
        if (color === undefined) {
          continue;
        }
        used.add(color);
        const offset = (row * finalWidth + column) * 4;
        for (let part = 0; part < 4; part++) {
          output[offset + part] = channel(color, part);
        }
      }
    }
    return { width: finalWidth, height: finalHeight, rgba: output };
  });

  const spanX = columnLines[outWidth] - columnLines[0];
  const spanY = rowLines[outHeight] - rowLines[0];
  const cleared = checkerboard
    ? "checkerboard"
    : background === undefined
      ? undefined
      : toHex(background);
  return {
    images,
    pixelSize: (spanX / outWidth + spanY / outHeight) / 2,
    confidence,
    colors: used.size,
    ...(cleared === undefined ? {} : { background: cleared }),
  };
}

function toHex(color: ColorKey): string {
  return `#${[0, 1, 2]
    .map((index) => channel(color, index).toString(16).padStart(2, "0"))
    .join("")}`;
}

/**
 * Cells this close to the background colour (Euclidean, in RGB) are cleared with it: generated
 * images fringe their backgrounds with near-misses where the art's edge was blended in.
 */
const BACKGROUND_DISTANCE = 40;
/** A background must fill at least this share of the edge's cells. */
const BACKGROUND_EDGE_SHARE = 0.4;

/** The indices of a grid's edge cells, each once. */
function edgeIndices(width: number, height: number): number[] {
  const edge: number[] = [];
  for (let column = 0; column < width; column++) {
    edge.push(column);
    if (height > 1) {
      edge.push((height - 1) * width + column);
    }
  }
  for (let row = 1; row < height - 1; row++) {
    edge.push(row * width);
    if (width > 1) {
      edge.push(row * width + width - 1);
    }
  }
  return edge;
}

/**
 * The commonest colour on the edge of every frame, or undefined when no colour fills enough of
 * the edge to be a background.
 */
function pickBackground(
  frames: (ColorKey | undefined)[][],
  width: number,
  height: number,
): ColorKey | undefined {
  const edge = edgeIndices(width, height);
  const counts = new Map<ColorKey, number>();
  for (const cells of frames) {
    for (const index of edge) {
      const color = cells[index];
      if (color !== undefined) {
        counts.set(color, (counts.get(color) ?? 0) + 1);
      }
    }
  }
  let background: ColorKey | undefined;
  let most = 0;
  for (const [color, count] of counts) {
    if (
      count > most ||
      (count === most && background !== undefined && color < background)
    ) {
      background = color;
      most = count;
    }
  }
  if (
    background === undefined ||
    most < edge.length * frames.length * BACKGROUND_EDGE_SHARE
  ) {
    return undefined;
  }
  return background;
}

/**
 * Clears the background colour from the edge inwards through cells of that colour or close to
 * it (four-way).
 */
function floodBackground(
  cells: (ColorKey | undefined)[],
  width: number,
  height: number,
  background: ColorKey,
): void {
  const limit = BACKGROUND_DISTANCE * BACKGROUND_DISTANCE;
  const isBackground = (index: number): boolean => {
    const color = cells[index];
    return color !== undefined && distanceSquared(color, background) <= limit;
  };
  const stack = edgeIndices(width, height).filter(isBackground);
  while (stack.length > 0) {
    const index = stack.pop() as number;
    if (!isBackground(index)) {
      continue;
    }
    cells[index] = undefined;
    const row = Math.floor(index / width);
    const column = index % width;
    if (column > 0) stack.push(index - 1);
    if (column < width - 1) stack.push(index + 1);
    if (row > 0) stack.push(index - width);
    if (row < height - 1) stack.push(index + width);
  }
}

/** A checkerboard's two colours must fill at least this share of the image's border. */
const CHECKER_EDGE_SHARE = 0.6;
/** And the rarer of the two at least this share, so a solid background is not taken for one. */
const CHECKER_MINOR_SHARE = 0.15;
/** Its colours are greys: no channel strays further than this from the others. */
const CHECKER_GREY_SPREAD = 24;
/** Screen pixels this close (Euclidean, in RGB) to either colour are part of the board. */
const CHECKER_DISTANCE = 30;

/**
 * Generated images often paint the "transparent" checkerboard that image editors show instead of
 * leaving the background empty. When the border of every frame is mostly two greys, both well
 * represented, clears every screen pixel near either grey that the border reaches (four-way),
 * before the grid is looked for: the board's squares would otherwise draw a grid of their own.
 * Returns whether a board was found.
 */
function clearCheckerboard(
  frames: Uint8Array[],
  width: number,
  height: number,
): boolean {
  const edge = edgeIndices(width, height);
  const bins = new Map<number, { count: number; sum: number[] }>();
  let total = 0;
  for (const rgba of frames) {
    for (const index of edge) {
      const offset = index * 4;
      if (rgba[offset + 3] === 0) {
        continue;
      }
      total++;
      const red = rgba[offset];
      const green = rgba[offset + 1];
      const blue = rgba[offset + 2];
      const key = ((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4);
      let bin = bins.get(key);
      if (bin === undefined) {
        bin = { count: 0, sum: [0, 0, 0] };
        bins.set(key, bin);
      }
      bin.count++;
      bin.sum[0] += red;
      bin.sum[1] += green;
      bin.sum[2] += blue;
    }
  }
  if (total === 0) {
    return false;
  }
  const ranked = [...bins.values()].sort((a, b) => b.count - a.count);
  const means = ranked.map((bin) => bin.sum.map((sum) => sum / bin.count));
  // Bins split a colour that sits on a boundary; fold near neighbours into the two leaders.
  const leaders: { color: number[]; count: number }[] = [];
  for (let index = 0; index < ranked.length; index++) {
    const color = means[index];
    const near = leaders.find(
      (leader) => distance(leader.color, color) <= CHECKER_DISTANCE / 2,
    );
    if (near) {
      near.count += ranked[index].count;
    } else if (leaders.length < 2) {
      leaders.push({ color, count: ranked[index].count });
    }
  }
  if (leaders.length < 2) {
    return false;
  }
  const [first, second] = leaders;
  const grey = (color: number[]): boolean =>
    Math.max(...color) - Math.min(...color) <= CHECKER_GREY_SPREAD;
  if (
    !grey(first.color) ||
    !grey(second.color) ||
    first.count + second.count < total * CHECKER_EDGE_SHARE ||
    Math.min(first.count, second.count) < total * CHECKER_MINOR_SHARE ||
    distance(first.color, second.color) < 8
  ) {
    return false;
  }
  for (const rgba of frames) {
    const isBoard = (index: number): boolean => {
      const offset = index * 4;
      if (rgba[offset + 3] === 0) {
        return false;
      }
      const color = [rgba[offset], rgba[offset + 1], rgba[offset + 2]];
      return (
        distance(color, first.color) <= CHECKER_DISTANCE ||
        distance(color, second.color) <= CHECKER_DISTANCE
      );
    };
    const stack = edge.filter(isBoard);
    while (stack.length > 0) {
      const index = stack.pop() as number;
      if (!isBoard(index)) {
        continue;
      }
      rgba.fill(0, index * 4, index * 4 + 4);
      const row = Math.floor(index / width);
      const column = index % width;
      if (column > 0) stack.push(index - 1);
      if (column < width - 1) stack.push(index + 1);
      if (row > 0) stack.push(index - width);
      if (row < height - 1) stack.push(index + width);
    }
  }
  return true;
}

function distance(left: number[], right: number[]): number {
  return Math.hypot(left[0] - right[0], left[1] - right[1], left[2] - right[2]);
}

/** The smallest box holding every opaque cell of every frame; the whole grid when none is. */
function opaqueBounds(
  frames: (ColorKey | undefined)[][],
  width: number,
  height: number,
): { left: number; top: number; right: number; bottom: number } {
  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      if (frames.some((cells) => cells[row * width + column] !== undefined)) {
        left = Math.min(left, column);
        right = Math.max(right, column + 1);
        top = Math.min(top, row);
        bottom = Math.max(bottom, row + 1);
      }
    }
  }
  return right > left
    ? { left, top, right, bottom }
    : { left: 0, top: 0, right: width, bottom: height };
}

import {
  ancestorsOf,
  flattenFrame,
  isLayerShown,
  type Layer,
  MotifError,
  type Sprite,
  type TagDirection,
} from "@motif/core";

/** How cells are placed: in rows of `columns`, or packed tightly into a near-square sheet. */
export type SheetLayout = "rows" | "packed";

export interface SpriteSheetOptions {
  /** Whole-number enlargement, nearest neighbour. Defaults to 1. */
  scale?: number;
  /** Export only this tag's frames. Defaults to every frame. */
  tag?: string;
  /** Frames per row, for the rows layout. Defaults to all frames in one row. */
  columns?: number;
  /** Image file name recorded in the metadata. */
  imageName: string;
  /** Cut each cell down to its drawn pixels; the metadata says where it sat. */
  trim?: boolean;
  /** Transparent pixels between cells and around the sheet's edge. Defaults to 0. */
  padding?: number;
  layout?: SheetLayout;
  /** Cells that look the same are stored once and share a rectangle. */
  mergeDuplicates?: boolean;
  /** One cell per visible layer per frame, instead of the flattened frame. */
  splitLayers?: boolean;
}

export interface SpriteSheet {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  /** Frame rectangles, durations and tags, in the JSON layout Aseprite exports and game engines read. */
  metadata: SpriteSheetMetadata;
}

export interface SheetRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpriteSheetMetadata {
  frames: {
    /**
     * The frame's number in this sheet, such as "0": Phaser's `createFromAseprite` looks
     * frames up by it. With split layers, "<sprite> (<layer>) <number>", since a number
     * alone would repeat for every layer.
     */
    filename: string;
    frame: SheetRect;
    rotated: false;
    trimmed: boolean;
    /** Where the cell's pixels sat within the whole frame. */
    spriteSourceSize: SheetRect;
    sourceSize: { w: number; h: number };
    duration: number;
  }[];
  meta: {
    app: "motif";
    image: string;
    format: "RGBA8888";
    size: { w: number; h: number };
    scale: string;
    frameTags: {
      name: string;
      from: number;
      to: number;
      direction: TagDirection;
    }[];
    /** Named regions, in Aseprite's layout: one key, for every frame, scaled with the sheet. */
    slices: {
      name: string;
      color: string;
      keys: {
        frame: number;
        bounds: SheetRect;
        center?: SheetRect;
        pivot?: { x: number; y: number };
      }[];
    }[];
    /** With split layers: the layers, in the order their cells repeat within each frame. */
    layers?: { name: string; opacity: number; blendMode: string }[];
  };
}

export function requireScale(scale: number | undefined): number {
  const value = scale ?? 1;
  if (!Number.isInteger(value) || value < 1 || value > 64) {
    throw new MotifError(
      "invalid_argument",
      `scale must be a whole number from 1 to 64; got ${value}.`,
    );
  }
  return value;
}

/** Enlarges straight-alpha RGBA by a whole factor without smoothing. */
export function scaleNearest(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  scale: number,
): Uint8ClampedArray {
  if (scale === 1) {
    return rgba;
  }
  const scaled = new Uint8ClampedArray(width * scale * height * scale * 4);
  for (let y = 0; y < height * scale; y++) {
    const sourceRow = Math.floor(y / scale) * width;
    for (let x = 0; x < width * scale; x++) {
      const source = (sourceRow + Math.floor(x / scale)) * 4;
      scaled.set(
        rgba.subarray(source, source + 4),
        (y * width * scale + x) * 4,
      );
    }
  }
  return scaled;
}

/** The smallest rectangle around the pixels that are not fully transparent; null when none are. */
export function opaqueBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): SheetRect | null {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] !== 0) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  }
  return right < 0
    ? null
    : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

function crop(
  rgba: Uint8ClampedArray,
  width: number,
  rect: SheetRect,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rect.w * rect.h * 4);
  for (let row = 0; row < rect.h; row++) {
    const start = ((rect.y + row) * width + rect.x) * 4;
    out.set(rgba.subarray(start, start + rect.w * 4), row * rect.w * 4);
  }
  return out;
}

/**
 * Places rectangles on shelves, tallest first, in a sheet about as wide as it is tall.
 * Returns each rectangle's top-left, in input order, and the sheet size.
 */
export function packRects(
  sizes: readonly { w: number; h: number }[],
  padding: number,
): { positions: { x: number; y: number }[]; width: number; height: number } {
  const area = sizes.reduce(
    (sum, size) => sum + (size.w + padding) * (size.h + padding),
    0,
  );
  const widest = Math.max(0, ...sizes.map((size) => size.w));
  const limit = Math.max(widest + 2 * padding, Math.ceil(Math.sqrt(area)));
  const order = sizes
    .map((size, index) => ({ ...size, index }))
    .sort((a, b) => b.h - a.h || b.w - a.w || a.index - b.index);
  const positions: { x: number; y: number }[] = new Array(sizes.length);
  let x = padding;
  let y = padding;
  let shelf = 0;
  let width = 0;
  for (const rect of order) {
    if (x > padding && x + rect.w + padding > limit) {
      x = padding;
      y += shelf + padding;
      shelf = 0;
    }
    positions[rect.index] = { x, y };
    x += rect.w + padding;
    shelf = Math.max(shelf, rect.h);
    width = Math.max(width, x);
  }
  return {
    positions,
    width: Math.max(width, padding * 2),
    height: sizes.length === 0 ? padding * 2 : y + shelf + padding,
  };
}

/** One cell of the sheet before it is placed. */
interface Cell {
  filename: string;
  duration: number;
  rgba: Uint8ClampedArray;
  /** Where `rgba` sits in the whole frame (already scaled). */
  source: SheetRect;
  /** The cell it repeats, when duplicates are merged. */
  sameAs?: number;
}

/** The sprite with only one layer (and the groups around it) showing. */
function soloLayer(sprite: Sprite, index: number): Sprite {
  const keep = new Set([
    sprite.layers[index].id,
    ...ancestorsOf(sprite.layers, index).map((group) => group.id),
  ]);
  return {
    ...sprite,
    layers: sprite.layers.map((layer) => ({
      ...layer,
      visible: keep.has(layer.id),
    })),
  };
}

/** FNV-1a over the bytes: a quick key for spotting identical cells. */
function hashBytes(bytes: Uint8ClampedArray): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < bytes.length; index++) {
    hash = Math.imul(hash ^ bytes[index], 0x01000193);
  }
  return hash >>> 0;
}

function sameBytes(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}

function requirePadding(padding: number | undefined): number {
  const value = padding ?? 0;
  if (!Number.isInteger(value) || value < 0 || value > 64) {
    throw new MotifError(
      "invalid_argument",
      `padding must be a whole number from 0 to 64; got ${value}.`,
    );
  }
  return value;
}

/**
 * Lays frames out in a sheet with matching metadata: in rows (left to right, then top to
 * bottom) or packed, optionally trimmed, padded, de-duplicated and split by layer.
 */
export function buildSpriteSheet(
  sprite: Sprite,
  options: SpriteSheetOptions,
): SpriteSheet {
  const scale = requireScale(options.scale);
  const padding = requirePadding(options.padding);
  let first = 0;
  let last = sprite.frames.length - 1;
  if (options.tag !== undefined) {
    const tag = sprite.tags.find((candidate) => candidate.name === options.tag);
    if (!tag) {
      throw new MotifError(
        "invalid_argument",
        `No tag "${options.tag}". Tags: ${sprite.tags.map((candidate) => candidate.name).join(", ") || "none"}.`,
      );
    }
    first = sprite.frames.findIndex((frame) => frame.id === tag.fromFrame);
    last = sprite.frames.findIndex((frame) => frame.id === tag.toFrame);
  }
  const frames = sprite.frames.slice(first, last + 1);
  const fullWidth = sprite.width * scale;
  const fullHeight = sprite.height * scale;

  // What each frame is made of: the flattened frame, or each visible layer on its own.
  const sources: { sprite: Sprite; prefix: string; layer?: Layer }[] =
    options.splitLayers
      ? sprite.layers.flatMap((layer, index) =>
          !layer.group && !layer.reference && isLayerShown(sprite.layers, index)
            ? [
                {
                  sprite: soloLayer(sprite, index),
                  prefix: `${sprite.name} (${layer.name}) `,
                  layer,
                },
              ]
            : [],
        )
      : [{ sprite, prefix: "" }];

  const cells: Cell[] = [];
  const seen = new Map<string, number[]>();
  frames.forEach((frame, frameIndex) => {
    for (const source of sources) {
      const whole = scaleNearest(
        flattenFrame(source.sprite, frame.id),
        sprite.width,
        sprite.height,
        scale,
      );
      let rect: SheetRect = { x: 0, y: 0, w: fullWidth, h: fullHeight };
      if (options.trim) {
        // An empty frame keeps one transparent pixel, so it still has a place.
        rect = opaqueBounds(whole, fullWidth, fullHeight) ?? {
          x: 0,
          y: 0,
          w: 1,
          h: 1,
        };
      }
      const rgba =
        rect.w === fullWidth && rect.h === fullHeight
          ? whole
          : crop(whole, fullWidth, rect);
      const cell: Cell = {
        filename: `${source.prefix}${frameIndex}`,
        duration: frame.durationMs,
        rgba,
        source: rect,
      };
      if (options.mergeDuplicates) {
        const key = `${rect.w}x${rect.h}:${hashBytes(rgba)}`;
        const candidates = seen.get(key) ?? [];
        const earlier = candidates.find((candidate) =>
          sameBytes(cells[candidate].rgba, rgba),
        );
        if (earlier === undefined) {
          seen.set(key, [...candidates, cells.length]);
        } else {
          cell.sameAs = earlier;
        }
      }
      cells.push(cell);
    }
  });

  const placed = cells
    .map((cell, index) => ({ cell, index }))
    .filter(({ cell }) => cell.sameAs === undefined);
  const positions = new Map<number, { x: number; y: number }>();
  let width: number;
  let height: number;
  if (options.layout === "packed") {
    const packed = packRects(
      placed.map(({ cell }) => ({ w: cell.source.w, h: cell.source.h })),
      padding,
    );
    placed.forEach(({ index }, at) => {
      positions.set(index, packed.positions[at]);
    });
    width = packed.width;
    height = packed.height;
  } else {
    const columns = options.columns ?? placed.length;
    if (!Number.isInteger(columns) || columns < 1) {
      throw new MotifError(
        "invalid_argument",
        `columns must be a whole number of at least 1; got ${columns}.`,
      );
    }
    // Every slot is as big as the biggest cell, so rows and columns line up.
    const slotWidth = Math.max(1, ...placed.map(({ cell }) => cell.source.w));
    const slotHeight = Math.max(1, ...placed.map(({ cell }) => cell.source.h));
    const across = Math.max(1, Math.min(columns, placed.length));
    const rows = Math.ceil(placed.length / columns);
    placed.forEach(({ index }, at) => {
      positions.set(index, {
        x: padding + (at % columns) * (slotWidth + padding),
        y: padding + Math.floor(at / columns) * (slotHeight + padding),
      });
    });
    width = padding + across * (slotWidth + padding);
    height = Math.max(padding * 2, padding + rows * (slotHeight + padding));
  }

  const rgba = new Uint8ClampedArray(width * height * 4);
  for (const { cell, index } of placed) {
    const { x, y } = positions.get(index) ?? { x: 0, y: 0 };
    const rowBytes = cell.source.w * 4;
    for (let row = 0; row < cell.source.h; row++) {
      rgba.set(
        cell.rgba.subarray(row * rowBytes, (row + 1) * rowBytes),
        ((y + row) * width + x) * 4,
      );
    }
  }

  const metadata: SpriteSheetMetadata = {
    frames: cells.map((cell, index) => {
      const { x, y } = positions.get(cell.sameAs ?? index) ?? { x: 0, y: 0 };
      return {
        filename: cell.filename,
        frame: { x, y, w: cell.source.w, h: cell.source.h },
        rotated: false,
        trimmed: options.trim === true,
        spriteSourceSize: { ...cell.source },
        sourceSize: { w: fullWidth, h: fullHeight },
        duration: cell.duration,
      };
    }),
    meta: {
      app: "motif",
      image: options.imageName,
      format: "RGBA8888",
      size: { w: width, h: height },
      scale: String(scale),
      // Tag frame numbers are positions within this sheet, as engines expect.
      frameTags: sprite.tags.flatMap((tag) => {
        const from = frames.findIndex((frame) => frame.id === tag.fromFrame);
        const to = frames.findIndex((frame) => frame.id === tag.toFrame);
        return from >= 0 && to >= 0
          ? [
              {
                name: tag.name,
                from,
                to,
                direction: tag.direction ?? "forward",
              },
            ]
          : [];
      }),
      slices: sprite.slices.map((slice) => ({
        name: slice.name,
        color: `${slice.color ?? "#0000ff"}ff`,
        keys: [
          {
            frame: 0,
            bounds: {
              x: slice.x * scale,
              y: slice.y * scale,
              w: slice.width * scale,
              h: slice.height * scale,
            },
            ...(slice.center
              ? {
                  center: {
                    x: slice.center.x * scale,
                    y: slice.center.y * scale,
                    w: slice.center.width * scale,
                    h: slice.center.height * scale,
                  },
                }
              : {}),
            ...(slice.pivot
              ? {
                  pivot: {
                    x: slice.pivot.x * scale,
                    y: slice.pivot.y * scale,
                  },
                }
              : {}),
          },
        ],
      })),
      ...(options.splitLayers
        ? {
            layers: sources.map((source) => ({
              name: source.layer?.name ?? "",
              opacity: Math.round((source.layer?.opacity ?? 1) * 255),
              blendMode: source.layer?.blendMode ?? "normal",
            })),
          }
        : {}),
    },
  };
  return { width, height, rgba, metadata };
}

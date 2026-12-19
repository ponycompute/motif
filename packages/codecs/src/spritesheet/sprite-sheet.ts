import {
  flattenFrame,
  MotifError,
  type Sprite,
  type TagDirection,
} from "@motif/core";

export interface SpriteSheetOptions {
  /** Whole-number enlargement, nearest neighbour. Defaults to 1. */
  scale?: number;
  /** Export only this tag's frames. Defaults to every frame. */
  tag?: string;
  /** Frames per row. Defaults to all frames in one row. */
  columns?: number;
  /** Image file name recorded in the metadata. */
  imageName: string;
}

export interface SpriteSheet {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  /** Frame rectangles, durations and tags, in the JSON layout Aseprite exports and game engines read. */
  metadata: SpriteSheetMetadata;
}

export interface SpriteSheetMetadata {
  frames: {
    filename: string;
    frame: { x: number; y: number; w: number; h: number };
    rotated: false;
    trimmed: false;
    spriteSourceSize: { x: number; y: number; w: number; h: number };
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

/** Lays frames out in a grid, left to right then top to bottom, with matching metadata. */
export function buildSpriteSheet(
  sprite: Sprite,
  options: SpriteSheetOptions,
): SpriteSheet {
  const scale = requireScale(options.scale);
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
  const columns = options.columns ?? frames.length;
  if (!Number.isInteger(columns) || columns < 1) {
    throw new MotifError(
      "invalid_argument",
      `columns must be a whole number of at least 1; got ${columns}.`,
    );
  }
  const rows = Math.ceil(frames.length / columns);
  const cellWidth = sprite.width * scale;
  const cellHeight = sprite.height * scale;
  const width = cellWidth * Math.min(columns, frames.length);
  const height = cellHeight * rows;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const metadata: SpriteSheetMetadata = {
    frames: [],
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
    },
  };
  frames.forEach((frame, index) => {
    const x = (index % columns) * cellWidth;
    const y = Math.floor(index / columns) * cellHeight;
    const cell = scaleNearest(
      flattenFrame(sprite, frame.id),
      sprite.width,
      sprite.height,
      scale,
    );
    for (let row = 0; row < cellHeight; row++) {
      rgba.set(
        cell.subarray(row * cellWidth * 4, (row + 1) * cellWidth * 4),
        ((y + row) * width + x) * 4,
      );
    }
    metadata.frames.push({
      filename: `${sprite.name} ${index}`,
      frame: { x, y, w: cellWidth, h: cellHeight },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: cellWidth, h: cellHeight },
      sourceSize: { w: cellWidth, h: cellHeight },
      duration: frame.durationMs,
    });
  });
  return { width, height, rgba, metadata };
}

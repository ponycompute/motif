import {
  DEFAULT_FRAME_DURATION_MS,
  MAX_SPRITE_SIZE,
  MotifError,
} from "@motif/core";
import {
  buildSprite,
  type DraftCel,
  type DraftTag,
} from "../import/build-sprite";
import { placeRgba } from "../import/rgba-patch";
import type { ImportOptions, ImportResult } from "../import/types";
import { ImportWarnings } from "../import/warnings";
import type { DecodedPng } from "../png/decode";
import { readPngSource } from "../png/import";

/** How to cut a sheet into frames: by the frame data written beside it, or as an even grid. */
export type SheetSlicing =
  | {
      /** The text of the .json beside the sheet, in the layout Aseprite and Motif export. */
      frameData: string;
    }
  | {
      frameWidth: number;
      frameHeight: number;
      /** How many cells to take, left to right then top to bottom. Defaults to all but empty cells at the end. */
      frameCount?: number;
    };

/** One frame of a sheet: where it is in the image and where it goes on the sprite's canvas. */
interface SheetFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  canvasX: number;
  canvasY: number;
  durationMs: number;
}

interface SheetLayout {
  canvasWidth: number;
  canvasHeight: number;
  frames: SheetFrame[];
  tags: DraftTag[];
  /** How many times the sheet says it was enlarged; 1 when it does not say. */
  scale: number;
}

function fail(message: string): never {
  throw new MotifError("invalid_argument", message);
}

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : undefined;
}

function wholeNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value)
    ? value
    : undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Whether a .json file is sprite sheet frame data rather than something else that is JSON. */
export function looksLikeFrameData(text: string): boolean {
  const frames = asObject(parseJson(text))?.frames;
  return typeof frames === "object" && frames !== null;
}

/** Reads frame data in the layout Aseprite exports: `frames` as a list or keyed by name. */
function layoutFromFrameData(
  text: string,
  image: DecodedPng,
  warnings: ImportWarnings,
): SheetLayout {
  const data = asObject(parseJson(text));
  const listed = data?.frames;
  const entries = Array.isArray(listed)
    ? listed
    : Object.values(asObject(listed) ?? {});
  if (!data || entries.length === 0) {
    fail(
      'The frame data lists no frames. Motif reads the .json that Aseprite, Motif and most packers write beside a sheet, with a "frames" list.',
    );
  }

  let canvasWidth = 0;
  let canvasHeight = 0;
  const frames = entries.map((entry, index): SheetFrame => {
    const item = asObject(entry);
    const rect = asObject(item?.frame);
    const x = wholeNumber(rect?.x);
    const y = wholeNumber(rect?.y);
    const width = wholeNumber(rect?.w);
    const height = wholeNumber(rect?.h);
    if (
      x === undefined ||
      y === undefined ||
      width === undefined ||
      height === undefined ||
      width < 1 ||
      height < 1
    ) {
      fail(`Frame ${index + 1} in the frame data has no usable rectangle.`);
    }
    if (item?.rotated === true) {
      fail(
        `Frame ${index + 1} in the frame data is stored rotated, which Motif cannot read. Export the sheet without rotation.`,
      );
    }
    if (
      x < 0 ||
      y < 0 ||
      x + width > image.width ||
      y + height > image.height
    ) {
      fail(
        `Frame ${index + 1} in the frame data (${width}x${height} at ${x}, ${y}) lies outside the ${image.width}x${image.height} image, so the data does not belong to this image.`,
      );
    }
    // A trimmed frame is a cut-out of a larger canvas: sourceSize is the canvas, and
    // spriteSourceSize says where the cut-out sits on it.
    const placed = asObject(item?.spriteSourceSize);
    const source = asObject(item?.sourceSize);
    const canvasX = wholeNumber(placed?.x) ?? 0;
    const canvasY = wholeNumber(placed?.y) ?? 0;
    canvasWidth = Math.max(
      canvasWidth,
      wholeNumber(source?.w) ?? 0,
      canvasX + width,
    );
    canvasHeight = Math.max(
      canvasHeight,
      wholeNumber(source?.h) ?? 0,
      canvasY + height,
    );
    const duration = item?.duration;
    return {
      x,
      y,
      width,
      height,
      canvasX,
      canvasY,
      durationMs:
        typeof duration === "number" ? duration : DEFAULT_FRAME_DURATION_MS,
    };
  });

  const meta = asObject(data.meta);
  const tags: DraftTag[] = [];
  for (const entry of Array.isArray(meta?.frameTags) ? meta.frameTags : []) {
    const tag = asObject(entry);
    const from = wholeNumber(tag?.from);
    const to = wholeNumber(tag?.to);
    if (!tag || from === undefined || to === undefined) {
      continue;
    }
    const name = typeof tag.name === "string" ? tag.name : "";
    if (typeof tag.direction === "string" && tag.direction !== "forward") {
      warnings.add(
        `Tag "${name}" plays ${tag.direction}; Motif tags always play forward.`,
      );
    }
    tags.push({ name, from, to });
  }
  const scale = Number(meta?.scale ?? 1);
  return {
    canvasWidth,
    canvasHeight,
    frames,
    tags,
    scale: Number.isInteger(scale) && scale > 1 ? scale : 1,
  };
}

function isEmpty(image: DecodedPng, frame: SheetFrame): boolean {
  for (let row = 0; row < frame.height; row++) {
    const start = ((frame.y + row) * image.width + frame.x) * 4;
    for (let column = 0; column < frame.width; column++) {
      if (image.rgba[start + column * 4 + 3] !== 0) {
        return false;
      }
    }
  }
  return true;
}

function layoutFromGrid(
  frameWidth: number,
  frameHeight: number,
  frameCount: number | undefined,
  image: DecodedPng,
  warnings: ImportWarnings,
): SheetLayout {
  for (const [name, value] of [
    ["frameWidth", frameWidth],
    ["frameHeight", frameHeight],
  ] as const) {
    if (!Number.isInteger(value) || value < 1 || value > MAX_SPRITE_SIZE) {
      fail(
        `${name} must be a whole number from 1 to ${MAX_SPRITE_SIZE}; got ${value}.`,
      );
    }
  }
  const columns = Math.floor(image.width / frameWidth);
  const rows = Math.floor(image.height / frameHeight);
  const cells = columns * rows;
  if (cells === 0) {
    fail(
      `Frames of ${frameWidth}x${frameHeight} do not fit in this ${image.width}x${image.height} image.`,
    );
  }
  if (
    frameCount !== undefined &&
    (!Number.isInteger(frameCount) || frameCount < 1 || frameCount > cells)
  ) {
    fail(
      `frameCount must be a whole number from 1 to ${cells}, the number of ${frameWidth}x${frameHeight} frames this ${image.width}x${image.height} image holds; got ${frameCount}.`,
    );
  }
  const extraWidth = image.width - columns * frameWidth;
  const extraHeight = image.height - rows * frameHeight;
  if (extraWidth > 0 || extraHeight > 0) {
    const strips = [
      extraWidth > 0 && `${extraWidth} px at the right`,
      extraHeight > 0 && `${extraHeight} px at the bottom`,
    ].filter(Boolean);
    warnings.add(
      `The image is ${image.width}x${image.height}, which is not a whole number of ${frameWidth}x${frameHeight} frames; ${strips.join(" and ")} were left out.`,
    );
  }

  const frames = Array.from(
    { length: frameCount ?? cells },
    (_, index): SheetFrame => ({
      x: (index % columns) * frameWidth,
      y: Math.floor(index / columns) * frameHeight,
      width: frameWidth,
      height: frameHeight,
      canvasX: 0,
      canvasY: 0,
      durationMs: DEFAULT_FRAME_DURATION_MS,
    }),
  );
  if (frameCount === undefined) {
    // A grid is often wider than the animation is long, leaving blank cells at the end.
    let kept = frames.length;
    while (kept > 1 && isEmpty(image, frames[kept - 1])) {
      kept--;
    }
    if (kept < frames.length) {
      const dropped = frames.length - kept;
      warnings.add(
        dropped === 1
          ? `The last cell of the sheet is empty and was left out. To keep it as a blank frame, give the number of frames (${frames.length}).`
          : `The last ${dropped} cells of the sheet are empty and were left out. To keep them as blank frames, give the number of frames (${frames.length}).`,
      );
      frames.length = kept;
    }
  }
  return {
    canvasWidth: frameWidth,
    canvasHeight: frameHeight,
    frames,
    tags: [],
    scale: 1,
  };
}

function crop(image: DecodedPng, frame: SheetFrame): Uint8Array {
  const pixels = new Uint8Array(frame.width * frame.height * 4);
  for (let row = 0; row < frame.height; row++) {
    const start = ((frame.y + row) * image.width + frame.x) * 4;
    pixels.set(
      image.rgba.subarray(start, start + frame.width * 4),
      row * frame.width * 4,
    );
  }
  return pixels;
}

/** Undoes a whole-number enlargement, or returns undefined when the pixels are not such blocks. */
function shrink(
  pixels: Uint8Array,
  width: number,
  height: number,
  scale: number,
): Uint8Array | undefined {
  if (width % scale !== 0 || height % scale !== 0) {
    return undefined;
  }
  const smallWidth = width / scale;
  const small = new Uint8Array(smallWidth * (height / scale) * 4);
  const view = new Uint32Array(
    pixels.buffer,
    pixels.byteOffset,
    width * height,
  );
  const smallView = new Uint32Array(small.buffer);
  for (let y = 0; y < height; y++) {
    const smallRow = Math.floor(y / scale) * smallWidth;
    for (let x = 0; x < width; x++) {
      const color = view[y * width + x];
      const index = smallRow + Math.floor(x / scale);
      if (y % scale === 0 && x % scale === 0) {
        smallView[index] = color;
      } else if (smallView[index] !== color) {
        return undefined;
      }
    }
  }
  return small;
}

/** The sheet at the size it was drawn, when it says it was enlarged and its pixels agree. */
function atDrawnSize(
  layout: SheetLayout,
  crops: Uint8Array[],
  warnings: ImportWarnings,
): { layout: SheetLayout; crops: Uint8Array[] } {
  const { scale } = layout;
  if (scale === 1) {
    return { layout, crops };
  }
  const divides = (value: number) => value % scale === 0;
  const shrunk =
    divides(layout.canvasWidth) &&
    divides(layout.canvasHeight) &&
    layout.frames.every(
      (frame) => divides(frame.canvasX) && divides(frame.canvasY),
    )
      ? crops.map((pixels, index) =>
          shrink(
            pixels,
            layout.frames[index].width,
            layout.frames[index].height,
            scale,
          ),
        )
      : [];
  if (shrunk.length === 0 || shrunk.includes(undefined)) {
    warnings.add(
      `The frame data says the sheet was enlarged ${scale}x, but its pixels are not ${scale}x${scale} blocks, so it was imported at the size it is.`,
    );
    return { layout, crops };
  }
  return {
    layout: {
      ...layout,
      canvasWidth: layout.canvasWidth / scale,
      canvasHeight: layout.canvasHeight / scale,
      frames: layout.frames.map((frame) => ({
        ...frame,
        width: frame.width / scale,
        height: frame.height / scale,
        canvasX: frame.canvasX / scale,
        canvasY: frame.canvasY / scale,
      })),
    },
    crops: shrunk as Uint8Array[],
  };
}

/** Reads a PNG sprite sheet as a sprite of one layer, with a frame per cell of the sheet. */
export function importSpriteSheet(
  bytes: Uint8Array,
  slicing: SheetSlicing,
  options: ImportOptions,
): ImportResult {
  const warnings = new ImportWarnings();
  const { image, paletteSeed } = readPngSource(bytes, warnings);
  const sliced =
    "frameData" in slicing
      ? layoutFromFrameData(slicing.frameData, image, warnings)
      : layoutFromGrid(
          slicing.frameWidth,
          slicing.frameHeight,
          slicing.frameCount,
          image,
          warnings,
        );
  const { layout, crops } = atDrawnSize(
    sliced,
    sliced.frames.map((frame) => crop(image, frame)),
    warnings,
  );
  const cels = layout.frames.map((frame, index): DraftCel | undefined => {
    const patch = placeRgba(
      crops[index],
      frame.canvasX,
      frame.canvasY,
      frame.width,
      frame.height,
      layout.canvasWidth,
      layout.canvasHeight,
    );
    return patch && { patch, opacity: 1 };
  });
  return buildSprite(
    {
      format: "sprite sheet",
      width: layout.canvasWidth,
      height: layout.canvasHeight,
      layers: [{ name: "Layer 1", visible: true, opacity: 1, cels }],
      frameDurationsMs: layout.frames.map((frame) => frame.durationMs),
      tags: layout.tags,
      paletteSeed,
    },
    options,
    warnings,
  );
}

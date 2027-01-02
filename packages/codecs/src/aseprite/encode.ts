import {
  BLEND_MODES,
  base64ToBytes,
  blankCelPixels,
  celKey,
  compositesSeparately,
  isDirectColor,
  type Layer,
  layerDepth,
  type PixelData,
  parseHexColor,
  type Sprite,
  type TagDirection,
  tilemapSize,
  type UserData,
  unpackRgba,
} from "@motif/core";
import { zlibSync } from "fflate";
import { ByteWriter } from "./byte-writer";

// Implemented from the public file format description:
// https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md

const FILE_MAGIC = 0xa5e0;
const FRAME_MAGIC = 0xf1fa;
const HEADER_SIZE = 128;

const CHUNK_OLD_PALETTE = 0x0004;
const CHUNK_LAYER = 0x2004;
const CHUNK_CEL = 0x2005;
const CHUNK_COLOR_PROFILE = 0x2007;
const CHUNK_EXTERNAL_FILES = 0x2008;
const CHUNK_TAGS = 0x2018;
const CHUNK_PALETTE = 0x2019;
const CHUNK_USER_DATA = 0x2020;
const CHUNK_SLICE = 0x2022;
const CHUNK_TILESET = 0x2023;

const INDEXED_DEPTH = 8;
const GRAYSCALE_DEPTH = 16;
const RGBA_DEPTH = 32;
const HEADER_LAYER_OPACITY_VALID = 1;
const HEADER_GROUP_OPACITY_VALID = 2;
const LAYER_TYPE_IMAGE = 0;
const LAYER_TYPE_GROUP = 1;
const LAYER_TYPE_TILEMAP = 2;
const LAYER_VISIBLE = 1;
const LAYER_EDITABLE = 2;
const LAYER_BACKGROUND = 8;
const LAYER_REFERENCE = 64;
const CEL_LINKED = 1;
const CEL_COMPRESSED = 2;
const CEL_TILEMAP = 3;
const TILESET_HAS_TILES = 2;
const TILESET_ZERO_IS_EMPTY = 4;
const TILE_ID_MASK = 0x1fffffff;
const TILE_X_FLIP = 0x20000000;
const TILE_Y_FLIP = 0x40000000;
const TILE_DIAGONAL_FLIP = 0x80000000;
const PROFILE_SRGB = 1;
const USER_DATA_HAS_TEXT = 1;
const USER_DATA_HAS_COLOR = 2;
const USER_DATA_HAS_PROPERTIES = 4;
/** Aseprite's own grid for a new sprite; it only affects the editor's snapping. */
const GRID_SIZE = 16;

function chunk(type: number, body: ByteWriter): Uint8Array {
  return new ByteWriter()
    .u32(body.length + 6)
    .u16(type)
    .bytes(body.toBytes())
    .toBytes();
}

/** A user data chunk for the object written just before it. */
function userDataChunk({ text, color, properties }: UserData): Uint8Array {
  const body = new ByteWriter().u32(
    (text !== undefined ? USER_DATA_HAS_TEXT : 0) |
      (color !== undefined ? USER_DATA_HAS_COLOR : 0) |
      (properties !== undefined ? USER_DATA_HAS_PROPERTIES : 0),
  );
  if (text !== undefined) {
    body.string(text);
  }
  if (color !== undefined) {
    const { r, g, b, a } = parseHexColor(color);
    body.u8(r).u8(g).u8(b).u8(a);
  }
  if (properties !== undefined) {
    const maps = base64ToBytes(properties);
    body.u32(maps.length + 4).bytes(maps);
  }
  return chunk(CHUNK_USER_DATA, body);
}

function optionalUserData(data: UserData | undefined): Uint8Array[] {
  return data ? [userDataChunk(data)] : [];
}

/**
 * The colours of the file's palette. In an indexed sprite index 0 is the file's transparent
 * colour; in the direct modes that slot is only Motif's, so the file gets just the swatches.
 */
function fileColors(sprite: Sprite): readonly string[] {
  const { colors } = sprite.palette;
  return isDirectColor(sprite.colorMode) && colors.length > 1
    ? colors.slice(1)
    : colors;
}

/**
 * Motif's palette as Aseprite's, in the same order (see {@link fileColors}). Written twice, as Aseprite does: the old chunk for readers that predate the new
 * one, which is the only one that carries each colour's alpha.
 */
function paletteChunks(sprite: Sprite): Uint8Array[] {
  const colors = fileColors(sprite).map(parseHexColor);
  const old = new ByteWriter()
    .u16(1)
    .u8(0)
    .u8(colors.length & 0xff);
  const current = new ByteWriter()
    .u32(colors.length)
    .u32(0)
    .u32(colors.length - 1)
    .zeros(8);
  const seen = new Map<string, number>();
  fileColors(sprite).forEach((color, index) => {
    const { r, g, b, a } = colors[index];
    const nth = seen.get(color) ?? 0;
    seen.set(color, nth + 1);
    const name = sprite.colorNames?.[color]?.[nth];
    old.u8(r).u8(g).u8(b);
    current
      .u16(name ? 1 : 0)
      .u8(r)
      .u8(g)
      .u8(b)
      .u8(a);
    if (name) {
      current.string(name);
    }
  });
  return [chunk(CHUNK_OLD_PALETTE, old), chunk(CHUNK_PALETTE, current)];
}

/**
 * Motif's layer indices in the order the file lists them: bottom first, each group before
 * the layers inside it (Motif stacks a group above them).
 */
function fileOrder(sprite: Sprite): number[] {
  const order: number[] = [];
  const visit = (parent: string | undefined): void => {
    sprite.layers.forEach((layer, index) => {
      if (layer.parent === parent) {
        order.push(index);
        if (layer.group) {
          visit(layer.id);
        }
      }
    });
  };
  visit(undefined);
  return order;
}

/**
 * Whether the layer can be a background in the file, which has to be the bottom layer, in no
 * group, and opaque all over on every frame.
 */
function canBeBackground(sprite: Sprite, index: number): boolean {
  const layer = sprite.layers[index];
  if (
    index !== 0 ||
    layer.parent !== undefined ||
    layer.group ||
    layer.reference ||
    layer.tileset !== undefined ||
    layer.opacity < 1 ||
    (layer.blendMode ?? "normal") !== "normal"
  ) {
    return false;
  }
  const opaque = isDirectColor(sprite.colorMode)
    ? undefined
    : sprite.palette.colors.map((color) => parseHexColor(color).a === 255);
  return sprite.frames.every((frame) =>
    sprite.cels
      .get(celKey({ layer: layer.id, frame: frame.id }))
      ?.pixels.every((value) =>
        opaque ? opaque[value] : unpackRgba(value).a === 255,
      ),
  );
}

/** Layers that were a background in the opened file but can no longer be one, by name. */
export function formerBackgrounds(sprite: Sprite): string[] {
  return sprite.layers
    .filter(
      (layer, index) =>
        ((layer.asepriteFlags ?? 0) & LAYER_BACKGROUND) !== 0 &&
        !canBeBackground(sprite, index),
    )
    .map((layer) => layer.name);
}

/** The layer's flags from the file it came from, without a background it can no longer be. */
function keptFlags(sprite: Sprite, index: number): number {
  const flags = sprite.layers[index].asepriteFlags ?? LAYER_EDITABLE;
  return flags & LAYER_BACKGROUND && !canBeBackground(sprite, index)
    ? flags & ~LAYER_BACKGROUND
    : flags;
}

function layerChunks(sprite: Sprite, order: number[]): Uint8Array[] {
  return order.flatMap((index) => {
    const layer = sprite.layers[index];
    const tileset = tilesetIndex(sprite, layer.tileset);
    const body = new ByteWriter()
      .u16(
        (layer.visible ? LAYER_VISIBLE : 0) |
          keptFlags(sprite, index) |
          (layer.reference ? LAYER_REFERENCE : 0),
      )
      .u16(
        layer.group
          ? LAYER_TYPE_GROUP
          : tileset >= 0
            ? LAYER_TYPE_TILEMAP
            : LAYER_TYPE_IMAGE,
      )
      .u16(layerDepth(sprite.layers, index))
      .zeros(4)
      .u16(Math.max(0, BLEND_MODES.indexOf(layer.blendMode ?? "normal")))
      .u8(Math.round(layer.opacity * 255))
      .zeros(3)
      .string(layer.name);
    if (tileset >= 0) {
      body.u32(tileset);
    }
    return [chunk(CHUNK_LAYER, body), ...optionalUserData(layer.userData)];
  });
}

/** A tileset's number in the file: its place in the sprite's list, or -1. */
function tilesetIndex(sprite: Sprite, id: string | undefined): number {
  return id === undefined
    ? -1
    : sprite.tilesets.findIndex((tileset) => tileset.id === id);
}

/** Every tileset with its tiles stacked into one image, tile 0 (empty) first. */
function tilesetChunks(sprite: Sprite): Uint8Array[] {
  return sprite.tilesets.flatMap((tileset, index) => {
    const { tileWidth, tileHeight, tiles } = tileset;
    const image = blankCelPixels({
      ...sprite,
      width: tileWidth,
      height: tileHeight * tiles.length,
    });
    tiles.forEach((tile, tileIndex) => {
      image.set(tile, tileIndex * tileWidth * tileHeight);
    });
    const compressed = zlibSync(
      celBytes(
        sprite,
        image,
        0,
        0,
        tileWidth,
        image.length / tileWidth,
        tileWidth,
      ),
    );
    const written = chunk(
      CHUNK_TILESET,
      new ByteWriter()
        .u32(index)
        .u32(TILESET_HAS_TILES | TILESET_ZERO_IS_EMPTY)
        .u32(tiles.length)
        .u16(tileWidth)
        .u16(tileHeight)
        .u16(1) // the first tile after the empty one is shown as 1
        .zeros(14)
        .string(tileset.name)
        .u32(compressed.length)
        .bytes(compressed),
    );
    // The format wants a user data chunk for every tile after the tileset's own.
    return tileset.userData
      ? [
          written,
          userDataChunk(tileset.userData),
          ...tiles.map(() => userDataChunk({})),
        ]
      : [written];
  });
}

/** Aseprite's numbers for the directions a tag plays in. */
const ASEPRITE_DIRECTIONS: Record<TagDirection, number> = {
  forward: 0,
  reverse: 1,
  pingpong: 2,
};

function tagsChunk(sprite: Sprite): Uint8Array[] {
  if (sprite.tags.length === 0) {
    return [];
  }
  const indexOf = (id: string) =>
    sprite.frames.findIndex((frame) => frame.id === id);
  const body = new ByteWriter().u16(sprite.tags.length).zeros(8);
  for (const tag of sprite.tags) {
    body
      .u16(indexOf(tag.fromFrame))
      .u16(indexOf(tag.toFrame))
      .u8(ASEPRITE_DIRECTIONS[tag.direction ?? "forward"])
      .u16(0) // repeats for as long as it is played
      .zeros(6);
    // The colour goes here too, for readers from before tags had user data.
    const { r, g, b } = parseHexColor(tag.userData?.color ?? "#000000");
    body.u8(r).u8(g).u8(b).u8(0).string(tag.name);
  }
  return [
    chunk(CHUNK_TAGS, body),
    // All tags or none: each chunk belongs to the tag at the same place.
    ...(sprite.tags.some((tag) => tag.userData)
      ? sprite.tags.map((tag) => userDataChunk(tag.userData ?? {}))
      : []),
  ];
}

/** Each slice, with its colour in a user data chunk right after it, as Aseprite reads it. */
function sliceChunks(sprite: Sprite): Uint8Array[] {
  return sprite.slices.flatMap((slice) => {
    const flags = (slice.center ? 1 : 0) | (slice.pivot ? 2 : 0);
    const body = new ByteWriter()
      .u32(1) // one key, from the first frame on
      .u32(flags)
      .u32(0)
      .string(slice.name)
      .u32(0)
      .u32(slice.x)
      .u32(slice.y)
      .u32(slice.width)
      .u32(slice.height);
    if (slice.center) {
      body
        .u32(slice.center.x)
        .u32(slice.center.y)
        .u32(slice.center.width)
        .u32(slice.center.height);
    }
    if (slice.pivot) {
      body.u32(slice.pivot.x).u32(slice.pivot.y);
    }
    // Motif's slice colours are opaque; the file's alpha is kept in the user data.
    const alpha = slice.userData?.color?.slice(7) ?? "";
    return [
      chunk(CHUNK_SLICE, body),
      userDataChunk({
        ...slice.userData,
        color: `${slice.color ?? "#0000ff"}${alpha}`,
      }),
    ];
  });
}

/** Bytes per pixel in the file for each colour mode: indices, grey and alpha, or RGBA. */
function fileDepth(sprite: Sprite): number {
  return sprite.colorMode === "rgb"
    ? RGBA_DEPTH
    : sprite.colorMode === "grayscale"
      ? GRAYSCALE_DEPTH
      : INDEXED_DEPTH;
}

/** A rectangle of a cel's pixels as the file stores them. */
function celBytes(
  sprite: Sprite,
  pixels: PixelData,
  left: number,
  top: number,
  celWidth: number,
  celHeight: number,
  /** Pixels per row of `pixels`. */
  width = sprite.width,
): Uint8Array {
  const bytesPerPixel = fileDepth(sprite) / 8;
  const drawn = new Uint8Array(celWidth * celHeight * bytesPerPixel);
  let at = 0;
  for (let row = 0; row < celHeight; row++) {
    const start = (top + row) * width + left;
    for (let column = 0; column < celWidth; column++) {
      const value = pixels[start + column];
      if (bytesPerPixel === 1) {
        drawn[at++] = value;
        continue;
      }
      const { r, g, b, a } = unpackRgba(value);
      if (bytesPerPixel === 2) {
        drawn[at++] = r;
        drawn[at++] = a;
        continue;
      }
      drawn[at++] = r;
      drawn[at++] = g;
      drawn[at++] = b;
      drawn[at++] = a;
    }
  }
  return drawn;
}

/** One layer's cel on a frame with its user data; nothing for an empty cel without any. */
function celChunks(
  sprite: Sprite,
  layerIndex: number,
  fileIndex: number,
  frameId: string,
): Uint8Array[] {
  const key = celKey({ layer: sprite.layers[layerIndex].id, frame: frameId });
  const userData = sprite.celUserData?.[key];
  return [
    ...celChunk(sprite, layerIndex, fileIndex, frameId, userData !== undefined),
    ...optionalUserData(userData),
  ];
}

/**
 * One layer's cel on a frame, cut down to the pixels that are drawn. An empty cel gives
 * nothing, or with `keepEmpty` one transparent pixel, to have something to attach data to.
 */
function celChunk(
  sprite: Sprite,
  layerIndex: number,
  /** The layer's index in the file. */
  fileIndex: number,
  frameId: string,
  keepEmpty: boolean,
): Uint8Array[] {
  const { width, height } = sprite;
  const layerId = sprite.layers[layerIndex].id;
  const cel = sprite.cels.get(celKey({ layer: layerId, frame: frameId }));
  if (!cel) {
    return [];
  }
  const { pixels } = cel;
  // A cel linked to one on an earlier frame is written as a link to that frame.
  const frameIndex = sprite.frames.findIndex((frame) => frame.id === frameId);
  const linkedFrame = sprite.frames.findIndex(
    (frame, index) =>
      index < frameIndex &&
      sprite.cels.get(celKey({ layer: layerId, frame: frame.id })) === cel,
  );
  if (linkedFrame >= 0 && pixels.some((color) => color !== 0)) {
    return [
      chunk(
        CHUNK_CEL,
        new ByteWriter()
          .u16(fileIndex)
          .u16(0)
          .u16(0)
          .u8(255)
          .u16(CEL_LINKED)
          .u16(0)
          .zeros(5)
          .u16(linkedFrame),
      ),
    ];
  }
  const grid = sprite.tilemaps[celKey({ layer: layerId, frame: frameId })];
  const tileset = sprite.tilesets.find(
    (candidate) => candidate.id === sprite.layers[layerIndex].tileset,
  );
  if (grid && tileset) {
    if (!keepEmpty && grid.every((tile) => tile === 0)) {
      return [];
    }
    const tiles = new ByteWriter();
    for (const tile of grid) {
      tiles.u32(tile);
    }
    const { columns, rows } = tilemapSize(sprite, tileset);
    return [
      chunk(
        CHUNK_CEL,
        new ByteWriter()
          .u16(fileIndex)
          .u16(0)
          .u16(0)
          .u8(255)
          .u16(CEL_TILEMAP)
          .u16(0)
          .zeros(5)
          .u16(columns)
          .u16(rows)
          .u16(32)
          .u32(TILE_ID_MASK)
          .u32(TILE_X_FLIP)
          .u32(TILE_Y_FLIP)
          .u32(TILE_DIAGONAL_FLIP)
          .zeros(10)
          .bytes(zlibSync(tiles.toBytes())),
      ),
    ];
  }
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let index = 0; index < pixels.length; index++) {
    if (pixels[index] !== 0) {
      const x = index % width;
      const y = Math.floor(index / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) {
    if (!keepEmpty) {
      return [];
    }
    left = top = right = bottom = 0;
  }
  const celWidth = right - left + 1;
  const celHeight = bottom - top + 1;
  const drawn = celBytes(sprite, pixels, left, top, celWidth, celHeight);
  return [
    chunk(
      CHUNK_CEL,
      new ByteWriter()
        .u16(fileIndex)
        .u16(left)
        .u16(top)
        .u8(255) // Motif has no per-cel opacity
        .u16(CEL_COMPRESSED)
        .u16(0) // z-index: in the layer's own place
        .zeros(5)
        .u16(celWidth)
        .u16(celHeight)
        .bytes(zlibSync(drawn)),
    ),
  ];
}

/**
 * Whether the file says groups are composited separately. The format has one setting for all
 * groups: with it each group is composited on its own first; without it groups only gather
 * layers, and their opacity and blend mode do not count.
 */
function compositesGroups(sprite: Sprite): boolean {
  const groups = sprite.layers.filter((layer) => layer.group);
  return groups.length === 0 || groups.some(compositesSeparately);
}

/**
 * The groups that will look different in the file, by name: they let a blend mode inside
 * them reach what is below, but another group needs groups composited separately.
 */
export function groupsChangedByAseprite(sprite: Sprite): string[] {
  if (!compositesGroups(sprite)) {
    return [];
  }
  const blendsThrough = (group: Layer): boolean =>
    !compositesSeparately(group) &&
    sprite.layers.some(
      (layer) =>
        layer.parent === group.id &&
        ((layer.blendMode ?? "normal") !== "normal" ||
          (layer.group === true && blendsThrough(layer))),
    );
  return sprite.layers
    .filter((layer) => layer.group && blendsThrough(layer))
    .map((layer) => layer.name);
}

/**
 * Writes the sprite as an Aseprite file in the same colour mode (indexed, grayscale or RGBA):
 * every layer, frame, duration, tag and user data, with the palette in the same order.
 * Everything in a Motif sprite has a place in the format except what
 * {@link groupsChangedByAseprite} names.
 */
export function encodeAseprite(sprite: Sprite): Uint8Array {
  const order = fileOrder(sprite);
  const frames = sprite.frames.map((frame, frameIndex) => {
    const chunks = [
      ...(frameIndex === 0
        ? [
            chunk(
              CHUNK_COLOR_PROFILE,
              new ByteWriter().u16(PROFILE_SRGB).zeros(14),
            ),
            ...(sprite.externalFiles
              ? [
                  chunk(
                    CHUNK_EXTERNAL_FILES,
                    new ByteWriter().bytes(base64ToBytes(sprite.externalFiles)),
                  ),
                ]
              : []),
            ...paletteChunks(sprite),
            ...optionalUserData(sprite.userData),
            ...tilesetChunks(sprite),
            ...layerChunks(sprite, order),
            ...tagsChunk(sprite),
            ...sliceChunks(sprite),
          ]
        : []),
      ...order.flatMap((layerIndex, fileIndex) =>
        celChunks(sprite, layerIndex, fileIndex, frame.id),
      ),
    ];
    const size = chunks.reduce((total, part) => total + part.length, 16);
    const writer = new ByteWriter()
      .u32(size)
      .u16(FRAME_MAGIC)
      // The old 16-bit chunk count; the 32-bit one after it is what newer readers use.
      .u16(Math.min(chunks.length, 0xffff))
      .u16(frame.durationMs)
      .zeros(2)
      .u32(chunks.length);
    for (const part of chunks) {
      writer.bytes(part);
    }
    return writer.toBytes();
  });

  const file = new ByteWriter()
    .u32(frames.reduce((total, frame) => total + frame.length, HEADER_SIZE))
    .u16(FILE_MAGIC)
    .u16(sprite.frames.length)
    .u16(sprite.width)
    .u16(sprite.height)
    .u16(fileDepth(sprite))
    .u32(
      HEADER_LAYER_OPACITY_VALID |
        (compositesGroups(sprite) ? HEADER_GROUP_OPACITY_VALID : 0),
    )
    .u16(sprite.frames[0].durationMs) // the old file-wide speed; each frame has its own
    .zeros(8)
    .u8(0) // palette index 0 is transparent, as in Motif
    .zeros(3)
    .u16(fileColors(sprite).length)
    .u8(1) // square pixels
    .u8(1)
    .zeros(4) // grid origin
    .u16(GRID_SIZE)
    .u16(GRID_SIZE)
    .zeros(84);
  for (const frame of frames) {
    file.bytes(frame);
  }
  return file.toBytes();
}

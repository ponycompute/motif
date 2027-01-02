import {
  type BlendMode,
  bytesToBase64,
  DEFAULT_FRAME_DURATION_MS,
  MAX_TILE_SIZE,
  BLEND_MODES as MOTIF_BLEND_MODES,
  MotifError,
  type TagDirection,
  TRANSPARENT_COLOR,
  type UserData,
} from "@motif/core";
import { unzlibSync } from "fflate";
import {
  buildSprite,
  type DraftCel,
  type DraftLayer,
  type DraftTag,
  type SpriteDraft,
} from "../import/build-sprite";
import { type LayerNode, nestLayers } from "../import/layer-tree";
import { placeImage, placeRgba, type RgbaPatch } from "../import/rgba-patch";
import type { ImportOptions, ImportResult } from "../import/types";
import { ImportWarnings } from "../import/warnings";
import { ByteReader, truncated } from "./byte-reader";

// Implemented from the public file format description:
// https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md

const HEADER_SIZE = 128;
const FRAME_HEADER_SIZE = 16;
const FILE_MAGIC = 0xa5e0;
const FRAME_MAGIC = 0xf1fa;

const CHUNK_OLD_PALETTE = 0x0004;
const CHUNK_OLD_PALETTE_6BIT = 0x0011;
const CHUNK_LAYER = 0x2004;
const CHUNK_CEL = 0x2005;
const CHUNK_CEL_EXTRA = 0x2006;
const CHUNK_EXTERNAL_FILES = 0x2008;
const CHUNK_TAGS = 0x2018;
const CHUNK_PALETTE = 0x2019;
const CHUNK_TILESET = 0x2023;
const CHUNK_USER_DATA = 0x2020;
const CHUNK_SLICE = 0x2022;
const SLICE_NINE_PATCH = 1;
const SLICE_HAS_PIVOT = 2;
const USER_DATA_HAS_TEXT = 1;
const USER_DATA_HAS_COLOR = 2;
const USER_DATA_HAS_PROPERTIES = 4;

const HEADER_LAYER_OPACITY_VALID = 1;
const HEADER_GROUP_OPACITY_VALID = 2;

const LAYER_VISIBLE = 1;
const LAYER_BACKGROUND = 8;
const LAYER_REFERENCE = 64;
/** Editable, movement locked, background, prefer linked cels, collapsed: kept as they are. */
const LAYER_KEPT_FLAGS = 2 | 4 | LAYER_BACKGROUND | 16 | 32;
/** What a layer that is none of those has: just editable. */
const LAYER_USUAL_FLAGS = 2;

const LAYER_IMAGE = 0;
const LAYER_GROUP = 1;
const LAYER_TILEMAP = 2;

const CEL_RAW = 0;
const CEL_LINKED = 1;
const CEL_COMPRESSED = 2;
const CEL_TILEMAP = 3;

const TILESET_HAS_EXTERNAL_LINK = 1;
const TILESET_HAS_TILES = 2;
const TILESET_ZERO_IS_EMPTY = 4;

// Motif's BLEND_MODES list the blend modes in the file format's numbering, normal = 0.
const TAG_DIRECTIONS = ["forward", "reverse", "ping-pong", "reverse ping-pong"];

/** Larger cels are refused rather than allocated; Motif canvases are at most 1024x1024. */
const MAX_CEL_PIXELS = 4096 * 4096;
const MAX_PALETTE_ENTRIES = 65_536;

type Rgba = readonly [
  r: number,
  g: number,
  b: number,
  a: number,
  name?: string,
];
type Palette = Rgba[];

interface Header {
  frameCount: number;
  width: number;
  height: number;
  depth: 8 | 16 | 32;
  flags: number;
  speed: number;
  transparentIndex: number;
  pixelWidth: number;
  pixelHeight: number;
}

/** Something in the file that user data can be attached to. */
interface UserDataHolder {
  userData?: UserData;
}

interface AseLayer extends UserDataHolder {
  flags: number;
  type: number;
  childLevel: number;
  blendMode: number;
  opacity: number;
  name: string;
  tilesetId: number;
}

interface AseCel extends UserDataHolder {
  type: number;
  x: number;
  y: number;
  opacity: number;
  zIndex: number;
  /** Pixels for image cels, tiles for tilemap cels. */
  width: number;
  height: number;
  linkFrame: number;
  data: Uint8Array;
  bitsPerTile: number;
  tileIdMask: number;
  xFlipMask: number;
  yFlipMask: number;
  diagonalFlipMask: number;
}

interface AseTileset extends UserDataHolder {
  name: string;
  count: number;
  tileWidth: number;
  tileHeight: number;
  zeroIsEmpty: boolean;
  /** Compressed tile images; undefined when the tiles live in another file. */
  data: Uint8Array | undefined;
  tilesHaveUserData?: boolean;
}

interface AseFrame {
  durationMs: number;
  /** Cels keyed by layer index. */
  cels: Map<number, AseCel>;
  /** The palette in effect on this frame (shared between frames that do not change it). */
  palette: Palette;
}

interface AseTag extends UserDataHolder {
  from: number;
  to: number;
  direction: number;
  repeat: number;
  name: string;
}

interface AseFile extends UserDataHolder {
  header: Header;
  layers: AseLayer[];
  frames: AseFrame[];
  tags: AseTag[];
  tilesets: Map<number, AseTileset>;
  slices: AseSlice[];
  /** The external files chunk as it is, base64. */
  externalFiles?: string;
}

interface AseSlice extends UserDataHolder {
  name: string;
  /** The first key's frame; Motif keeps one shape for every frame. */
  keyCount: number;
  x: number;
  y: number;
  width: number;
  height: number;
  center?: { x: number; y: number; width: number; height: number };
  pivot?: { x: number; y: number };
}

/** A slice chunk: its keys give its shape from a frame on; Motif keeps the first. */
function readSlice(reader: ByteReader): AseSlice {
  const keyCount = reader.u32();
  const flags = reader.u32();
  reader.skip(4);
  const name = reader.string();
  const slice: AseSlice = { name, keyCount, x: 0, y: 0, width: 1, height: 1 };
  if (keyCount > 0) {
    reader.u32(); // the frame the key starts at
    slice.x = reader.i32();
    slice.y = reader.i32();
    slice.width = reader.u32();
    slice.height = reader.u32();
    if (flags & SLICE_NINE_PATCH) {
      slice.center = {
        x: reader.i32(),
        y: reader.i32(),
        width: reader.u32(),
        height: reader.u32(),
      };
    }
    if (flags & SLICE_HAS_PIVOT) {
      slice.pivot = { x: reader.i32(), y: reader.i32() };
    }
  }
  return slice;
}

/** A user data chunk, or undefined when it holds nothing. */
function readUserData(reader: ByteReader): UserData | undefined {
  const flags = reader.u32();
  const data: UserData = {};
  if (flags & USER_DATA_HAS_TEXT) {
    const text = reader.string();
    if (text !== "") {
      data.text = text;
    }
  }
  if (flags & USER_DATA_HAS_COLOR) {
    data.color = hex([reader.u8(), reader.u8(), reader.u8(), reader.u8()]);
  }
  if (flags & USER_DATA_HAS_PROPERTIES) {
    // The size counts its own four bytes; the number of property maps comes first after it.
    const maps = reader.bytes(Math.max(0, reader.u32() - 4));
    if (maps.some((byte) => byte !== 0)) {
      data.properties = bytesToBase64(maps);
    }
  }
  return Object.keys(data).length > 0 ? data : undefined;
}

function readHeader(bytes: Uint8Array): Header {
  const notAseprite = new MotifError(
    "invalid_argument",
    "This is not an Aseprite file (.aseprite or .ase).",
  );
  if (bytes.length < HEADER_SIZE) {
    throw notAseprite;
  }
  const reader = new ByteReader(bytes, 0, HEADER_SIZE);
  reader.skip(4);
  if (reader.u16() !== FILE_MAGIC) {
    throw notAseprite;
  }
  const frameCount = reader.u16();
  const width = reader.u16();
  const height = reader.u16();
  const depth = reader.u16();
  const flags = reader.u32();
  const speed = reader.u16();
  reader.skip(8);
  const transparentIndex = reader.u8();
  reader.skip(3);
  reader.u16();
  const pixelWidth = reader.u8();
  const pixelHeight = reader.u8();
  if (depth !== 8 && depth !== 16 && depth !== 32) {
    throw new MotifError(
      "invalid_argument",
      `This Aseprite file uses ${depth} bits per pixel; Motif can read 8 (indexed), 16 (grayscale) and 32 (RGBA).`,
    );
  }
  return {
    frameCount,
    width,
    height,
    depth,
    flags,
    speed,
    transparentIndex,
    pixelWidth,
    pixelHeight,
  };
}

function resizePalette(palette: Palette, size: number): void {
  if (size > MAX_PALETTE_ENTRIES) {
    throw truncated();
  }
  const previous = palette.length;
  palette.length = size;
  palette.fill([0, 0, 0, 255], previous);
}

function applyPaletteChunk(palette: Palette, reader: ByteReader): void {
  const size = reader.u32();
  const first = reader.u32();
  const last = reader.u32();
  reader.skip(8);
  resizePalette(palette, Math.max(size, palette.length));
  if (last >= MAX_PALETTE_ENTRIES) {
    throw truncated();
  }
  for (let index = first; index <= last; index++) {
    const flags = reader.u16();
    const color = [reader.u8(), reader.u8(), reader.u8(), reader.u8()] as const;
    palette[index] = flags & 1 ? [...color, reader.string()] : color;
  }
  palette.length = size;
}

function applyOldPaletteChunk(
  palette: Palette,
  reader: ByteReader,
  sixBit: boolean,
): void {
  const scale = (value: number) =>
    sixBit ? (value << 2) | (value >> 4) : value;
  const packets = reader.u16();
  let index = 0;
  for (let packet = 0; packet < packets; packet++) {
    index += reader.u8();
    const count = reader.u8() || 256;
    if (index + count > palette.length) {
      resizePalette(palette, index + count);
    }
    for (let color = 0; color < count; color++) {
      palette[index++] = [
        scale(reader.u8()),
        scale(reader.u8()),
        scale(reader.u8()),
        255,
      ];
    }
  }
}

function readLayer(reader: ByteReader): AseLayer {
  const flags = reader.u16();
  const type = reader.u16();
  const childLevel = reader.u16();
  reader.skip(4);
  const blendMode = reader.u16();
  const opacity = reader.u8();
  reader.skip(3);
  const name = reader.string();
  const tilesetId = type === LAYER_TILEMAP ? reader.u32() : -1;
  return { flags, type, childLevel, blendMode, opacity, name, tilesetId };
}

function readCel(reader: ByteReader): [layerIndex: number, cel: AseCel] {
  const layerIndex = reader.u16();
  const cel: AseCel = {
    x: reader.i16(),
    y: reader.i16(),
    opacity: reader.u8(),
    type: reader.u16(),
    zIndex: reader.i16(),
    width: 0,
    height: 0,
    linkFrame: 0,
    data: new Uint8Array(0),
    bitsPerTile: 0,
    tileIdMask: 0,
    xFlipMask: 0,
    yFlipMask: 0,
    diagonalFlipMask: 0,
  };
  reader.skip(5);
  if (cel.type === CEL_LINKED) {
    cel.linkFrame = reader.u16();
  } else if (cel.type === CEL_RAW || cel.type === CEL_COMPRESSED) {
    cel.width = reader.u16();
    cel.height = reader.u16();
    cel.data = reader.rest();
  } else if (cel.type === CEL_TILEMAP) {
    cel.width = reader.u16();
    cel.height = reader.u16();
    cel.bitsPerTile = reader.u16();
    cel.tileIdMask = reader.u32();
    cel.xFlipMask = reader.u32();
    cel.yFlipMask = reader.u32();
    cel.diagonalFlipMask = reader.u32();
    reader.skip(10);
    cel.data = reader.rest();
  }
  return [layerIndex, cel];
}

function readTags(reader: ByteReader): AseTag[] {
  const count = reader.u16();
  reader.skip(8);
  const tags: AseTag[] = [];
  for (let index = 0; index < count; index++) {
    const from = reader.u16();
    const to = reader.u16();
    const direction = reader.u8();
    const repeat = reader.u16();
    reader.skip(6);
    // Files from before tags had user data keep the tag's colour here; black means none.
    const color = hex([reader.u8(), reader.u8(), reader.u8(), 255]);
    reader.skip(1);
    tags.push({
      from,
      to,
      direction,
      repeat,
      name: reader.string(),
      ...(color === "#000000" ? {} : { userData: { color } }),
    });
  }
  return tags;
}

function readTileset(reader: ByteReader): [id: number, tileset: AseTileset] {
  const id = reader.u32();
  const flags = reader.u32();
  const count = reader.u32();
  const tileWidth = reader.u16();
  const tileHeight = reader.u16();
  reader.skip(16);
  const name = reader.string();
  if (flags & TILESET_HAS_EXTERNAL_LINK) {
    reader.skip(8);
  }
  const data =
    flags & TILESET_HAS_TILES ? reader.bytes(reader.u32()) : undefined;
  return [
    id,
    {
      name,
      count,
      tileWidth,
      tileHeight,
      zeroIsEmpty: (flags & TILESET_ZERO_IS_EMPTY) !== 0,
      data,
    },
  ];
}

function readFile(bytes: Uint8Array, warnings: ImportWarnings): AseFile {
  const header = readHeader(bytes);
  const layers: AseLayer[] = [];
  const frames: AseFrame[] = [];
  const tags: AseTag[] = [];
  const tilesets = new Map<number, AseTileset>();
  const slices: AseSlice[] = [];
  const sprite: UserDataHolder = {};
  let externalFiles: string | undefined;
  let palette: Palette = [];
  let offset = HEADER_SIZE;

  for (let frameIndex = 0; frameIndex < header.frameCount; frameIndex++) {
    const frameHeader = new ByteReader(
      bytes,
      offset,
      Math.min(bytes.length, offset + FRAME_HEADER_SIZE),
    );
    const size = frameHeader.u32();
    if (frameHeader.u16() !== FRAME_MAGIC) {
      throw truncated();
    }
    const oldChunkCount = frameHeader.u16();
    const duration = frameHeader.u16();
    frameHeader.skip(2);
    const newChunkCount = frameHeader.u32();
    const end = offset + size;
    if (size < FRAME_HEADER_SIZE || end > bytes.length) {
      throw truncated();
    }

    const chunkCount = newChunkCount !== 0 ? newChunkCount : oldChunkCount;
    const cels = new Map<number, AseCel>();
    const newPalettes: ByteReader[] = [];
    const oldPalettes: [ByteReader, boolean][] = [];
    let at = offset + FRAME_HEADER_SIZE;
    // What the next user data chunks belong to, in order: the object just read, or each tag of
    // a tags chunk. After a tileset's own come its tiles'.
    let awaiting: UserDataHolder[] = [];
    let tilesOf: AseTileset | undefined;
    for (let chunk = 0; chunk < chunkCount && at < end; chunk++) {
      const chunkHeader = new ByteReader(bytes, at, end);
      const chunkSize = chunkHeader.u32();
      const type = chunkHeader.u16();
      if (chunkSize < 6 || at + chunkSize > end) {
        throw truncated();
      }
      const body = new ByteReader(bytes, at + 6, at + chunkSize);
      if (type !== CHUNK_USER_DATA && type !== CHUNK_CEL_EXTRA) {
        awaiting = [];
        tilesOf = undefined;
      }
      switch (type) {
        case CHUNK_OLD_PALETTE:
        case CHUNK_OLD_PALETTE_6BIT:
          oldPalettes.push([body, type === CHUNK_OLD_PALETTE_6BIT]);
          awaiting = frameIndex === 0 ? [sprite] : [];
          break;
        case CHUNK_PALETTE:
          newPalettes.push(body);
          awaiting = frameIndex === 0 ? [sprite] : [];
          break;
        case CHUNK_LAYER: {
          const layer = readLayer(body);
          layers.push(layer);
          awaiting = [layer];
          break;
        }
        case CHUNK_CEL: {
          const [layerIndex, cel] = readCel(body);
          cels.set(layerIndex, cel);
          awaiting = [cel];
          break;
        }
        case CHUNK_TAGS: {
          const read = readTags(body);
          tags.push(...read);
          awaiting = read.slice();
          break;
        }
        case CHUNK_TILESET: {
          const [id, tileset] = readTileset(body);
          tilesets.set(id, tileset);
          awaiting = [tileset];
          tilesOf = tileset;
          break;
        }
        case CHUNK_SLICE: {
          const slice = readSlice(body);
          slices.push(slice);
          awaiting = [slice];
          break;
        }
        case CHUNK_EXTERNAL_FILES:
          externalFiles = bytesToBase64(body.rest());
          break;
        case CHUNK_USER_DATA: {
          const holder = awaiting.shift();
          let data: UserData | undefined;
          try {
            data = readUserData(body);
          } catch {
            warnings.add("Some user data is damaged and was left out.");
          }
          if (data && holder) {
            holder.userData = data;
          } else if (data && tilesOf) {
            tilesOf.tilesHaveUserData = true;
          }
          break;
        }
        default:
          // Colour profiles and the like carry nothing Motif can use.
          break;
      }
      at += chunkSize;
    }

    // The old palette chunks are only for readers that do not know the new one.
    if (newPalettes.length > 0) {
      palette = palette.slice();
      for (const reader of newPalettes) {
        applyPaletteChunk(palette, reader);
      }
    } else if (oldPalettes.length > 0) {
      palette = palette.slice();
      for (const [reader, sixBit] of oldPalettes) {
        applyOldPaletteChunk(palette, reader, sixBit);
      }
    }
    frames.push({
      durationMs: duration || header.speed || DEFAULT_FRAME_DURATION_MS,
      cels,
      palette,
    });
    offset = end;
  }
  return {
    header,
    layers,
    frames,
    tags,
    tilesets,
    slices,
    ...sprite,
    externalFiles,
  };
}

function inflate(
  data: Uint8Array,
  expectedLength: number,
): Uint8Array | undefined {
  try {
    const out = unzlibSync(data, { out: new Uint8Array(expectedLength) });
    return out.length === expectedLength ? out : undefined;
  } catch {
    return undefined;
  }
}

function hex(color: Rgba): string {
  const pair = (value: number) => value.toString(16).padStart(2, "0");
  const [r, g, b, a] = color;
  return `#${pair(r)}${pair(g)}${pair(b)}${a === 255 ? "" : pair(a)}`;
}

type PixelWriter = (
  sourceIndex: number,
  target: Uint8Array,
  offset: number,
) => void;

class CelDecoder {
  readonly #file: AseFile;
  readonly #warnings: ImportWarnings;
  readonly #bytesPerPixel: number;
  readonly #tilesetPixels = new Map<AseTileset, Uint8Array | undefined>();
  readonly #patches = new Map<
    AseCel,
    Map<Palette | undefined, RgbaPatch | undefined>
  >();

  constructor(file: AseFile, warnings: ImportWarnings) {
    this.#file = file;
    this.#warnings = warnings;
    this.#bytesPerPixel = file.header.depth / 8;
  }

  /** The cel's pixels on the canvas, or undefined when nothing of it is visible. */
  patch(
    cel: AseCel,
    layer: AseLayer,
    palette: Palette,
    where: string,
  ): RgbaPatch | undefined {
    // Only indexed pixels depend on the palette of the frame they are shown on.
    const paletteKey = this.#file.header.depth === 8 ? palette : undefined;
    let byPalette = this.#patches.get(cel);
    if (!byPalette) {
      byPalette = new Map();
      this.#patches.set(cel, byPalette);
    }
    if (!byPalette.has(paletteKey)) {
      byPalette.set(paletteKey, this.#decode(cel, layer, palette, where));
    }
    return byPalette.get(paletteKey);
  }

  #decode(
    cel: AseCel,
    layer: AseLayer,
    palette: Palette,
    where: string,
  ): RgbaPatch | undefined {
    if (cel.width * cel.height > MAX_CEL_PIXELS) {
      throw new MotifError(
        "invalid_argument",
        `This Aseprite file has a ${cel.width}x${cel.height} cel (${where}), too large to import.`,
      );
    }
    const { width, height } = this.#file.header;
    const background = (layer.flags & LAYER_BACKGROUND) !== 0;
    const damaged = () => {
      this.#warnings.add(`The cel ${where} is damaged and was imported empty.`);
      return undefined;
    };

    if (cel.type === CEL_TILEMAP) {
      return this.#decodeTilemap(cel, layer, palette, damaged);
    }
    const length = cel.width * cel.height * this.#bytesPerPixel;
    const pixels =
      cel.type === CEL_COMPRESSED
        ? inflate(cel.data, length)
        : cel.data.length >= length
          ? cel.data
          : undefined;
    if (!pixels) {
      return damaged();
    }
    if (this.#file.header.depth === 32) {
      return placeRgba(
        pixels,
        cel.x,
        cel.y,
        cel.width,
        cel.height,
        width,
        height,
      );
    }
    return placeImage(
      cel.x,
      cel.y,
      cel.width,
      cel.height,
      width,
      height,
      this.#pixelWriter(pixels, palette, background),
    );
  }

  #decodeTilemap(
    cel: AseCel,
    layer: AseLayer,
    palette: Palette,
    damaged: () => undefined,
  ): RgbaPatch | undefined {
    const tileset = this.#file.tilesets.get(layer.tilesetId);
    const tilesetPixels = tileset && this.#tiles(tileset);
    const bytesPerTile = cel.bitsPerTile / 8;
    const tiles =
      bytesPerTile === 1 || bytesPerTile === 2 || bytesPerTile === 4
        ? inflate(cel.data, cel.width * cel.height * bytesPerTile)
        : undefined;
    if (!tileset || !tilesetPixels || !tiles) {
      return damaged();
    }
    const { tileWidth, tileHeight } = tileset;
    const tileView = new DataView(
      tiles.buffer,
      tiles.byteOffset,
      tiles.byteLength,
    );
    const readTile = (index: number): number =>
      bytesPerTile === 1
        ? tiles[index]
        : bytesPerTile === 2
          ? tileView.getUint16(index * 2, true)
          : tileView.getUint32(index * 4, true);
    const writeTilePixel = this.#pixelWriter(tilesetPixels, palette, false);
    const pixelWidth = cel.width * tileWidth;
    const square = tileWidth === tileHeight;

    return placeImage(
      cel.x,
      cel.y,
      pixelWidth,
      cel.height * tileHeight,
      this.#file.header.width,
      this.#file.header.height,
      (sourceIndex, target, offset) => {
        const x = sourceIndex % pixelWidth;
        const y = Math.floor(sourceIndex / pixelWidth);
        const tileX = Math.floor(x / tileWidth);
        const tileY = Math.floor(y / tileHeight);
        const value = readTile(tileY * cel.width + tileX);
        const id = (value & cel.tileIdMask) >>> 0;
        if (id >= tileset.count || (id === 0 && tileset.zeroIsEmpty)) {
          return;
        }
        // Undo the flips in reverse of the order they are applied: diagonal, then x, then y.
        let localX = x - tileX * tileWidth;
        let localY = y - tileY * tileHeight;
        if ((value & cel.yFlipMask) !== 0) {
          localY = tileHeight - 1 - localY;
        }
        if ((value & cel.xFlipMask) !== 0) {
          localX = tileWidth - 1 - localX;
        }
        if ((value & cel.diagonalFlipMask) !== 0 && square) {
          [localX, localY] = [localY, localX];
        }
        writeTilePixel(
          (id * tileHeight + localY) * tileWidth + localX,
          target,
          offset,
        );
      },
    );
  }

  #tiles(tileset: AseTileset): Uint8Array | undefined {
    if (!this.#tilesetPixels.has(tileset)) {
      const length =
        tileset.tileWidth *
        tileset.tileHeight *
        tileset.count *
        this.#bytesPerPixel;
      this.#tilesetPixels.set(
        tileset,
        tileset.data && length <= MAX_CEL_PIXELS * 4
          ? inflate(tileset.data, length)
          : undefined,
      );
    }
    return this.#tilesetPixels.get(tileset);
  }

  #pixelWriter(
    pixels: Uint8Array,
    palette: Palette,
    background: boolean,
  ): PixelWriter {
    switch (this.#file.header.depth) {
      case 32:
        return (index, target, offset) => {
          target[offset] = pixels[index * 4];
          target[offset + 1] = pixels[index * 4 + 1];
          target[offset + 2] = pixels[index * 4 + 2];
          target[offset + 3] = pixels[index * 4 + 3];
        };
      case 16:
        return (index, target, offset) => {
          const value = pixels[index * 2];
          target[offset] = value;
          target[offset + 1] = value;
          target[offset + 2] = value;
          target[offset + 3] = pixels[index * 2 + 1];
        };
      default: {
        const { transparentIndex } = this.#file.header;
        return (index, target, offset) => {
          const colorIndex = pixels[index];
          // The background layer is opaque, so the transparent index is a real colour there.
          if (colorIndex === transparentIndex && !background) {
            return;
          }
          const color = palette[colorIndex];
          if (!color) {
            this.#warnings.add(
              "Some pixels use colour numbers that are not in the palette; they were imported as transparent.",
            );
            return;
          }
          target[offset] = color[0];
          target[offset + 1] = color[1];
          target[offset + 2] = color[2];
          target[offset + 3] = background ? 255 : color[3];
        };
      }
    }
  }
}

function layerNodes(file: AseFile): LayerNode[] {
  const { flags } = file.header;
  const opacityValid = (flags & HEADER_LAYER_OPACITY_VALID) !== 0;
  const parents: number[] = [];
  return file.layers.map((layer, index) => {
    const level = Math.min(layer.childLevel, parents.length);
    parents.length = level;
    const parent = level > 0 ? parents[level - 1] : -1;
    parents.push(index);
    return {
      name: layer.name,
      visible: (layer.flags & LAYER_VISIBLE) !== 0,
      opacity: opacityValid ? layer.opacity / 255 : 1,
      parent,
      isGroup: layer.type === LAYER_GROUP,
      opacityAffectsChildren: (flags & HEADER_GROUP_OPACITY_VALID) !== 0,
    };
  });
}

function canImportLayer(
  file: AseFile,
  layer: AseLayer,
  warnings: ImportWarnings,
): boolean {
  if (layer.type === LAYER_TILEMAP) {
    if (!file.tilesets.get(layer.tilesetId)?.data) {
      warnings.add(
        `Tilemap layer "${layer.name}" was left out because its tileset is not stored in this file.`,
      );
      return false;
    }
    return true;
  }
  if (layer.type !== LAYER_IMAGE) {
    warnings.add(
      `Layer "${layer.name}" is of a kind Motif does not know and was left out.`,
    );
    return false;
  }
  return true;
}

/** The layer's blend mode; a group's counts only where the file says group blending is valid. */
function blendModeOf(
  file: AseFile,
  layer: AseLayer,
  warnings: ImportWarnings,
): BlendMode {
  const isGroup = layer.type === LAYER_GROUP;
  if (isGroup && (file.header.flags & HEADER_GROUP_OPACITY_VALID) === 0) {
    return "normal";
  }
  const mode = MOTIF_BLEND_MODES[layer.blendMode];
  if (!mode) {
    warnings.add(
      `${isGroup ? "Group" : "Layer"} "${layer.name}" uses blend mode number ${layer.blendMode}, which Motif does not know, so it was imported with normal blending.`,
    );
    return "normal";
  }
  return mode;
}

function draftCels(
  file: AseFile,
  layerIndex: number,
  layerName: string,
  decoder: CelDecoder,
  warnings: ImportWarnings,
): (DraftCel | undefined)[] {
  const layer = file.layers[layerIndex];
  let reordered = false;
  // Cels linked to the same cel get the same draft, so they import linked, unless a palette
  // change in between gives them different colours.
  const drafts = new Map<AseCel, Map<Palette, DraftCel | undefined>>();
  const cels = file.frames.map((frame, frameIndex) => {
    const where = `on layer "${layerName}", frame ${frameIndex + 1}`;
    const own = frame.cels.get(layerIndex);
    let cel = own;
    // Linked cels share the image, position and opacity of the cel they link to.
    for (let hops = 0; cel?.type === CEL_LINKED; hops++) {
      cel =
        hops < file.frames.length
          ? file.frames[cel.linkFrame]?.cels.get(layerIndex)
          : undefined;
      if (!cel) {
        warnings.add(
          `The linked cel ${where} points at a cel that does not exist, so it was imported empty.`,
        );
      }
    }
    if (!own || !cel) {
      return undefined;
    }
    reordered ||= own.zIndex !== 0;
    const byPalette =
      drafts.get(cel) ?? new Map<Palette, DraftCel | undefined>();
    drafts.set(cel, byPalette);
    if (byPalette.has(frame.palette)) {
      return byPalette.get(frame.palette);
    }
    const patch = decoder.patch(cel, layer, frame.palette, where);
    const draft = patch && { patch, opacity: cel.opacity / 255 };
    byPalette.set(frame.palette, draft);
    return draft;
  });
  if (reordered) {
    warnings.add(
      `Layer "${layerName}" has cels that move above or below other layers on some frames (z-index). Motif keeps each layer at one depth, so they were imported in the layer's usual place.`,
    );
  }
  return cels;
}

function draftTags(tags: AseTag[], warnings: ImportWarnings): DraftTag[] {
  return tags.map((tag) => {
    // Aseprite numbers its directions forward, reverse, ping-pong, reverse ping-pong.
    const direction: TagDirection =
      tag.direction === 1
        ? "reverse"
        : tag.direction === 2 || tag.direction === 3
          ? "pingpong"
          : "forward";
    if (tag.direction > 2) {
      const named = TAG_DIRECTIONS[tag.direction] ?? "an unknown direction";
      warnings.add(
        `Tag "${tag.name}" plays ${named}; Motif has no reverse ping-pong, so it plays ping-pong.`,
      );
    }
    if (tag.repeat > 0) {
      warnings.add(
        `Tag "${tag.name}" repeats ${tag.repeat} time${tag.repeat === 1 ? "" : "s"}; Motif tags have no repeat count.`,
      );
    }
    return {
      name: tag.name,
      from: tag.from,
      to: tag.to,
      direction,
      userData: tag.userData,
    };
  });
}

/** The layer's flags that Motif only keeps, unless they are the usual ones. */
function keptFlags(layer: AseLayer): number | undefined {
  const flags = layer.flags & LAYER_KEPT_FLAGS;
  return flags === LAYER_USUAL_FLAGS ? undefined : flags;
}

/** The names of the first frame's palette colours; see Sprite.colorNames. */
function colorNames({
  header,
  frames,
}: AseFile): Record<string, string[]> | undefined {
  const palette = frames[0]?.palette ?? [];
  const names: Record<string, string[]> = {};
  const add = (color: string, name = ""): void => {
    names[color] = [...(names[color] ?? []), name];
  };
  if (header.depth === 8) {
    // The transparent index becomes Motif's index 0.
    add(TRANSPARENT_COLOR, palette[header.transparentIndex]?.[4]);
  }
  palette.forEach((color, index) => {
    if (header.depth === 8 ? index !== header.transparentIndex : color[3] > 0) {
      add(hex(color), color[4]);
    }
  });
  const named = Object.entries(names).filter(([, all]) =>
    all.some((name) => name !== ""),
  );
  return named.length > 0 ? Object.fromEntries(named) : undefined;
}

/** Reads an Aseprite (.aseprite/.ase) file into a Motif sprite. */
export function decodeAseprite(
  bytes: Uint8Array,
  options: ImportOptions,
): ImportResult {
  const warnings = new ImportWarnings();
  const file = readFile(bytes, warnings);
  const { header } = file;
  if (
    header.pixelWidth !== 0 &&
    header.pixelHeight !== 0 &&
    header.pixelWidth !== header.pixelHeight
  ) {
    warnings.add(
      `The file uses ${header.pixelWidth}:${header.pixelHeight} pixels; Motif pixels are square, so the sprite will look stretched or squashed.`,
    );
  }

  const nested = nestLayers(layerNodes(file), (index) =>
    canImportLayer(file, file.layers[index], warnings),
  );
  const decoder = new CelDecoder(file, warnings);
  // Tilemap layers keep their grids where the tiles fit Motif's limits.
  const tilesetIndex = new Map<number, number>();
  const tilesets: NonNullable<SpriteDraft["tilesets"]> = [];
  const tilesetOf = (layer: AseLayer): { tileset?: number } => {
    const tileset = file.tilesets.get(layer.tilesetId);
    if (
      layer.type !== LAYER_TILEMAP ||
      !tileset ||
      tileset.tileWidth < 1 ||
      tileset.tileHeight < 1 ||
      tileset.tileWidth > MAX_TILE_SIZE ||
      tileset.tileHeight > MAX_TILE_SIZE
    ) {
      return {};
    }
    let index = tilesetIndex.get(layer.tilesetId);
    if (index === undefined) {
      index = tilesets.length;
      tilesets.push({
        name: tileset.name,
        tileWidth: tileset.tileWidth,
        tileHeight: tileset.tileHeight,
        userData: tileset.userData,
      });
      if (tileset.tilesHaveUserData) {
        warnings.add(
          `Tileset "${tileset.name}" has user data on single tiles. Motif keeps a tileset's user data but not its tiles', so that was left out.`,
        );
      }
      tilesetIndex.set(layer.tilesetId, index);
    }
    return { tileset: index };
  };
  const layers: DraftLayer[] = nested.map((layer) => ({
    name: layer.name,
    visible: layer.visible,
    opacity: layer.opacity,
    blendMode: blendModeOf(file, file.layers[layer.node], warnings),
    ...(layer.isGroup ? { group: true } : {}),
    ...(layer.isGroup && header.flags & HEADER_GROUP_OPACITY_VALID
      ? { isolated: true }
      : {}),
    userData: file.layers[layer.node].userData,
    asepriteFlags: keptFlags(file.layers[layer.node]),
    celUserData: file.frames.map(
      (frame) => frame.cels.get(layer.node)?.userData,
    ),
    ...(layer.parent >= 0 ? { parent: layer.parent } : {}),
    ...(!layer.isGroup && file.layers[layer.node].flags & LAYER_REFERENCE
      ? { reference: true }
      : {}),
    ...tilesetOf(file.layers[layer.node]),
    cels: layer.isGroup
      ? file.frames.map(() => undefined)
      : draftCels(file, layer.node, layer.name, decoder, warnings),
  }));

  // An indexed file's palette order matters to its author; the transparent index becomes 0.
  const filePalette = (file.frames[0]?.palette ?? [])
    .filter(
      (_, index) => header.depth !== 8 || index !== header.transparentIndex,
    )
    .map(hex);
  const paletteSeed = header.depth === 8 ? filePalette : [];

  return buildSprite(
    {
      format: "Aseprite",
      width: header.width,
      height: header.height,
      layers,
      frameDurationsMs: file.frames.map((frame) => frame.durationMs),
      tags: draftTags(file.tags, warnings),
      slices: file.slices.flatMap((slice) => {
        if (slice.keyCount === 0) {
          return [];
        }
        if (slice.keyCount > 1) {
          warnings.add(
            `Slice "${slice.name}" changes shape over the animation; Motif keeps one shape per slice, the first.`,
          );
        }
        const { keyCount: _, userData, ...kept } = slice;
        const color = userData?.color;
        // The colour is how the slice is drawn; what Motif has no field for stays user data.
        const { color: __, ...rest } = userData ?? {};
        const extra: UserData = {
          ...rest,
          ...(color && color.length > 7 ? { color } : {}),
        };
        return [
          {
            ...kept,
            ...(color ? { color: color.slice(0, 7) } : {}),
            ...(Object.keys(extra).length > 0 ? { userData: extra } : {}),
          },
        ];
      }),
      tilesets,
      paletteSeed,
      // RGBA and grayscale files stay that way, with their palette as swatches. An indexed
      // file can need more colours than Motif's palette holds; then it keeps them all as RGB.
      colorMode:
        header.depth === 32
          ? "rgb"
          : header.depth === 16
            ? "grayscale"
            : undefined,
      directWhenTooMany: "rgb",
      swatches: filePalette,
      userData: file.userData,
      externalFiles: file.externalFiles,
      colorNames: colorNames(file),
    },
    options,
    warnings,
  );
}

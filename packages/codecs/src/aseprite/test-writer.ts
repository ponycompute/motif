import { zlibSync } from "fflate";

// Builds .aseprite bytes from a description, following the public file format spec, so the
// importer can be tested without Aseprite installed.

export interface AseUserDataSpec {
  text?: string;
  color?: number[];
  /** The property maps after their size field, starting with how many there are. */
  properties?: number[];
}

export interface AseLayerSpec {
  userData?: AseUserDataSpec;
  name: string;
  type?: "image" | "group" | "tilemap";
  level?: number;
  visible?: boolean;
  /** 0 to 255. */
  opacity?: number;
  blendMode?: number;
  background?: boolean;
  reference?: boolean;
  /** Further flag bits, such as 32 for a collapsed group. */
  flags?: number;
  editable?: boolean;
  tilesetId?: number;
}

interface AseCelBase {
  userData?: AseUserDataSpec;
  layer: number;
  frame: number;
  x?: number;
  y?: number;
  opacity?: number;
  zIndex?: number;
}

export type AseCelSpec = AseCelBase &
  (
    | {
        kind: "raw" | "compressed";
        width: number;
        height: number;
        /** Pixel bytes in the file's colour depth. */
        pixels: number[];
      }
    | { kind: "linked"; linkFrame: number }
    | {
        kind: "tilemap";
        width: number;
        height: number;
        tiles: number[];
        bitsPerTile?: 8 | 16 | 32;
      }
  );

export interface AsePaletteSpec {
  frame?: number;
  chunk: "new" | "old" | "old6bit";
  /** [r, g, b] or [r, g, b, a]; channels 0..63 for "old6bit". */
  colors: number[][];
  /** For "new": the colours' names, "" for none. */
  names?: string[];
  first?: number;
  size?: number;
}

export interface AseTagSpec {
  name: string;
  from: number;
  to: number;
  direction?: number;
  repeat?: number;
  /** The colour inside the tags chunk, which old files use. */
  color?: number[];
}

export interface AseTilesetSpec {
  id: number;
  tileWidth: number;
  tileHeight: number;
  count: number;
  /** Tile images stacked vertically, in the file's colour depth. Omit for an external tileset. */
  pixels?: number[];
  /** The tileset's own, then its tiles'. */
  userData?: AseUserDataSpec[];
}

export interface AseSpec {
  /** The sprite's, written after the palette. */
  userData?: AseUserDataSpec;
  /** One per tag, written after the tags chunk. */
  tagUserData?: AseUserDataSpec[];
  width: number;
  height: number;
  depth: 8 | 16 | 32;
  flags?: number;
  speed?: number;
  transparentIndex?: number;
  pixelRatio?: [number, number];
  frameDurations: number[];
  layers: AseLayerSpec[];
  cels?: AseCelSpec[];
  palettes?: AsePaletteSpec[];
  tags?: AseTagSpec[];
  tilesets?: AseTilesetSpec[];
  /** Adds user data, slice, colour profile, cel extra and external file chunks. */
  noise?: boolean;
  /** Writes 0xFFFF in the old chunk count field so the reader must use the new one. */
  newChunkCount?: boolean;
}

class Bytes {
  readonly data: number[] = [];

  u8(value: number): this {
    this.data.push(value & 0xff);
    return this;
  }

  u16(value: number): this {
    return this.u8(value).u8(value >> 8);
  }

  u32(value: number): this {
    return this.u16(value & 0xffff).u16(value >>> 16);
  }

  zeros(count: number): this {
    for (let index = 0; index < count; index++) {
      this.u8(0);
    }
    return this;
  }

  string(value: string): this {
    const encoded = new TextEncoder().encode(value);
    return this.u16(encoded.length).raw(encoded);
  }

  raw(values: ArrayLike<number>): this {
    for (let index = 0; index < values.length; index++) {
      this.data.push(values[index]);
    }
    return this;
  }
}

function chunk(type: number, body: Bytes): number[] {
  return new Bytes()
    .u32(body.data.length + 6)
    .u16(type)
    .raw(body.data).data;
}

function paletteChunk(spec: AsePaletteSpec): number[] {
  const first = spec.first ?? 0;
  if (spec.chunk === "new") {
    const body = new Bytes()
      .u32(spec.size ?? first + spec.colors.length)
      .u32(first)
      .u32(first + spec.colors.length - 1)
      .zeros(8);
    spec.colors.forEach(([r, g, b, a = 255], index) => {
      const name = spec.names?.[index];
      body
        .u16(name ? 1 : 0)
        .u8(r)
        .u8(g)
        .u8(b)
        .u8(a);
      if (name) {
        body.string(name);
      }
    });
    return chunk(0x2019, body);
  }
  const body = new Bytes()
    .u16(1)
    .u8(first)
    .u8(spec.colors.length === 256 ? 0 : spec.colors.length);
  for (const [r, g, b] of spec.colors) {
    body.u8(r).u8(g).u8(b);
  }
  return chunk(spec.chunk === "old" ? 0x0004 : 0x0011, body);
}

function layerChunk(spec: AseLayerSpec): number[] {
  const type = { image: 0, group: 1, tilemap: 2 }[spec.type ?? "image"];
  const flags =
    (spec.visible === false ? 0 : 1) |
    (spec.editable === false ? 0 : 2) |
    (spec.flags ?? 0) |
    (spec.background ? 8 : 0) |
    (spec.reference ? 64 : 0);
  const body = new Bytes()
    .u16(flags)
    .u16(type)
    .u16(spec.level ?? 0)
    .u16(0)
    .u16(0)
    .u16(spec.blendMode ?? 0)
    .u8(spec.opacity ?? 255)
    .zeros(3)
    .string(spec.name);
  if (type === 2) {
    body.u32(spec.tilesetId ?? 0);
  }
  return chunk(0x2004, body);
}

function celChunk(spec: AseCelSpec): number[] {
  const type = { raw: 0, linked: 1, compressed: 2, tilemap: 3 }[spec.kind];
  const body = new Bytes()
    .u16(spec.layer)
    .u16(spec.x ?? 0)
    .u16(spec.y ?? 0)
    .u8(spec.opacity ?? 255)
    .u16(type)
    .u16(spec.zIndex ?? 0)
    .zeros(5);
  switch (spec.kind) {
    case "raw":
      body.u16(spec.width).u16(spec.height).raw(spec.pixels);
      break;
    case "compressed":
      body
        .u16(spec.width)
        .u16(spec.height)
        .raw(zlibSync(Uint8Array.from(spec.pixels)));
      break;
    case "linked":
      body.u16(spec.linkFrame);
      break;
    case "tilemap": {
      const bits = spec.bitsPerTile ?? 32;
      const tiles = new Bytes();
      for (const tile of spec.tiles) {
        if (bits === 8) {
          tiles.u8(tile);
        } else if (bits === 16) {
          tiles.u16(tile);
        } else {
          tiles.u32(tile);
        }
      }
      body
        .u16(spec.width)
        .u16(spec.height)
        .u16(bits)
        .u32(bits === 32 ? 0x1fffffff : (1 << bits) - 1)
        .u32(bits === 32 ? 0x20000000 : 0)
        .u32(bits === 32 ? 0x40000000 : 0)
        .u32(bits === 32 ? 0x80000000 : 0)
        .zeros(10)
        .raw(zlibSync(Uint8Array.from(tiles.data)));
      break;
    }
  }
  return chunk(0x2005, body);
}

function tilesetChunk(spec: AseTilesetSpec): number[] {
  const body = new Bytes()
    .u32(spec.id)
    .u32(spec.pixels ? 2 | 4 : 1 | 4)
    .u32(spec.count)
    .u16(spec.tileWidth)
    .u16(spec.tileHeight)
    .u16(1)
    .zeros(14)
    .string("tiles");
  if (spec.pixels) {
    const compressed = zlibSync(Uint8Array.from(spec.pixels));
    body.u32(compressed.length).raw(compressed);
  } else {
    body.u32(0).u32(0);
  }
  return chunk(0x2023, body);
}

function tagsChunk(tags: AseTagSpec[]): number[] {
  const body = new Bytes().u16(tags.length).zeros(8);
  for (const tag of tags) {
    body
      .u16(tag.from)
      .u16(tag.to)
      .u8(tag.direction ?? 0)
      .u16(tag.repeat ?? 0)
      .zeros(6)
      .raw(tag.color ?? [0, 0, 0])
      .u8(0)
      .string(tag.name);
  }
  return chunk(0x2018, body);
}

function userDataChunk(spec: AseUserDataSpec): number[] {
  const body = new Bytes().u32(
    (spec.text === undefined ? 0 : 1) |
      (spec.color ? 2 : 0) |
      (spec.properties ? 4 : 0),
  );
  if (spec.text !== undefined) {
    body.string(spec.text);
  }
  body.raw(spec.color ?? []);
  if (spec.properties) {
    body.u32(spec.properties.length + 4).raw(spec.properties);
  }
  return chunk(0x2020, body);
}

const userData = () => userDataChunk({ text: "note", color: [1, 2, 3, 255] });

export function writeAseprite(spec: AseSpec): Uint8Array {
  const frames = spec.frameDurations.map((duration, frameIndex) => {
    const chunks: number[][] = [];
    if (frameIndex === 0 && spec.noise) {
      chunks.push(
        chunk(0x2007, new Bytes().u16(1).u16(0).u32(0).zeros(8)),
        chunk(
          0x2008,
          new Bytes()
            .u32(1)
            .zeros(8)
            .u32(1)
            .u8(0)
            .zeros(7)
            .string("palette.gpl"),
        ),
      );
    }
    for (const palette of spec.palettes ?? []) {
      if ((palette.frame ?? 0) === frameIndex) {
        chunks.push(paletteChunk(palette));
      }
    }
    if (frameIndex === 0) {
      if (spec.noise) {
        chunks.push(userData());
      }
      if (spec.userData) {
        chunks.push(userDataChunk(spec.userData));
      }
      for (const layer of spec.layers) {
        chunks.push(layerChunk(layer));
        if (layer.userData) {
          chunks.push(userDataChunk(layer.userData));
        }
        if (spec.noise) {
          chunks.push(userData());
        }
      }
      for (const tileset of spec.tilesets ?? []) {
        chunks.push(tilesetChunk(tileset));
        chunks.push(...(tileset.userData ?? []).map(userDataChunk));
      }
      if (spec.tags) {
        chunks.push(tagsChunk(spec.tags));
        chunks.push(...(spec.tagUserData ?? []).map(userDataChunk));
        if (spec.noise) {
          chunks.push(...spec.tags.map(userData));
        }
      }
    }
    for (const cel of spec.cels ?? []) {
      if (cel.frame === frameIndex) {
        chunks.push(celChunk(cel));
        if (cel.userData) {
          chunks.push(userDataChunk(cel.userData));
        }
        if (spec.noise) {
          chunks.push(
            chunk(0x2006, new Bytes().u32(0).zeros(16).zeros(16)),
            userData(),
          );
        }
      }
    }
    if (frameIndex === 0 && spec.noise) {
      chunks.push(
        chunk(
          0x2022,
          new Bytes()
            .u32(1)
            .u32(0)
            .u32(0)
            .string("slice")
            .u32(0)
            .u32(0)
            .u32(0)
            .u32(1)
            .u32(1),
        ),
      );
    }
    const body = chunks.flat();
    return new Bytes()
      .u32(16 + body.length)
      .u16(0xf1fa)
      .u16(spec.newChunkCount ? 0xffff : chunks.length)
      .u16(duration)
      .zeros(2)
      .u32(spec.newChunkCount ? chunks.length : 0)
      .raw(body).data;
  });

  const [pixelWidth, pixelHeight] = spec.pixelRatio ?? [1, 1];
  const frameBytes = frames.flat();
  const header = new Bytes()
    .u32(128 + frameBytes.length)
    .u16(0xa5e0)
    .u16(spec.frameDurations.length)
    .u16(spec.width)
    .u16(spec.height)
    .u16(spec.depth)
    .u32(spec.flags ?? 1)
    .u16(spec.speed ?? 100)
    .zeros(8)
    .u8(spec.transparentIndex ?? 0)
    .zeros(3)
    .u16(0)
    .u8(pixelWidth)
    .u8(pixelHeight)
    .zeros(8)
    .zeros(84);
  return Uint8Array.from([...header.data, ...frameBytes]);
}

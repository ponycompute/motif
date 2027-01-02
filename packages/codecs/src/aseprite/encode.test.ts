import { expect, test } from "bun:test";
import {
  applyOps,
  celKey,
  createSprite,
  flattenFrame,
  packRgba,
  type Sprite,
} from "@motif/core";
import { unzlibSync } from "fflate";
import { renderExport } from "../export/render-export";
import { decodeAseprite } from "./decode";
import { encodeAseprite } from "./encode";

/** Two layers, three frames, a tag, and a palette with a see-through and an unused colour. */
function knight(): Sprite {
  const sprite = createSprite({
    id: "s",
    name: "knight",
    width: 6,
    height: 4,
    palette: ["#ff0000", "#00ff00", "#0000ff80", "#123456"],
  });
  applyOps(sprite, [
    { type: "add_layer", name: "Shadow / 그림자" },
    { type: "add_frame", durationMs: 80 },
    { type: "add_frame", durationMs: 1250 },
    { type: "update_layer", layer: "L1", opacity: 0.2 },
    { type: "update_layer", layer: "L2", visible: false },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [
        { x: 2, y: 1, color: 1 },
        { x: 4, y: 3, color: 3 },
      ],
    },
    {
      type: "set_pixels",
      target: { layer: "L2", frame: "F1" },
      pixels: [{ x: 0, y: 0, color: 2 }],
    },
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F3" },
      pixels: [{ x: 5, y: 0, color: 2 }],
    },
    {
      type: "set_tag",
      name: "idle",
      fromFrame: "F1",
      toFrame: "F2",
      direction: "reverse",
    },
    { type: "set_tag", name: "hit", fromFrame: "F3", toFrame: "F3" },
  ]);
  return sprite;
}

test("an exported sprite reads back with the same layers, frames, tags, palette and pixels", () => {
  const original = knight();
  const { sprite, warnings } = decodeAseprite(encodeAseprite(original), {
    id: "copy",
    name: "knight",
  });
  expect(warnings).toEqual([]);
  expect([sprite.width, sprite.height]).toEqual([6, 4]);
  // Every colour keeps its index, the unused one included.
  expect(sprite.palette).toEqual(original.palette);
  expect(sprite.layers).toEqual(original.layers);
  expect(sprite.frames).toEqual(original.frames);
  expect(sprite.tags).toEqual(original.tags);
  for (const layer of original.layers) {
    for (const frame of original.frames) {
      const key = celKey({ layer: layer.id, frame: frame.id });
      expect([key, ...(sprite.cels.get(key)?.pixels ?? [])]).toEqual([
        key,
        ...(original.cels.get(key)?.pixels ?? []),
      ]);
    }
  }
});

interface Chunk {
  frame: number;
  type: number;
  body: DataView;
}

/** Walks the file's frames and chunks by their size fields, checking that the sizes add up. */
function chunksOf(bytes: Uint8Array): Chunk[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Chunk[] = [];
  let offset = 128;
  for (let frame = 0; frame < view.getUint16(6, true); frame++) {
    const end = offset + view.getUint32(offset, true);
    expect(view.getUint16(offset + 4, true)).toBe(0xf1fa);
    const count = view.getUint32(offset + 12, true);
    expect(view.getUint16(offset + 6, true)).toBe(count);
    let at = offset + 16;
    for (let index = 0; index < count; index++) {
      const size = view.getUint32(at, true);
      chunks.push({
        frame,
        type: view.getUint16(at + 4, true),
        body: new DataView(bytes.buffer, bytes.byteOffset + at + 6, size - 6),
      });
      at += size;
    }
    expect(at).toBe(end);
    offset = end;
  }
  expect(offset).toBe(bytes.length);
  return chunks;
}

function frameDurations(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const durations: number[] = [];
  for (let offset = 128; offset < bytes.length; ) {
    durations.push(view.getUint16(offset + 8, true));
    offset += view.getUint32(offset, true);
  }
  return durations;
}

test("the file is laid out as the Aseprite format describes", () => {
  const bytes = encodeAseprite(knight());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(view.getUint32(0, true)).toBe(bytes.length);
  expect(view.getUint16(4, true)).toBe(0xa5e0);
  expect(view.getUint16(6, true)).toBe(3); // frames
  expect([view.getUint16(8, true), view.getUint16(10, true)]).toEqual([6, 4]);
  expect(view.getUint16(12, true)).toBe(8); // indexed colour
  expect(view.getUint32(14, true)).toBe(3); // layer and group opacity are meaningful
  expect(bytes[28]).toBe(0); // transparent palette index
  expect(view.getUint16(32, true)).toBe(5); // palette size, transparent slot included
  expect([bytes[34], bytes[35]]).toEqual([1, 1]); // square pixels

  const chunks = chunksOf(bytes);
  // Frame 1: colour profile, both palettes, two layers, tags, then its two cels.
  expect(chunks.map((chunk) => [chunk.frame, chunk.type])).toEqual([
    [0, 0x2007],
    [0, 0x0004],
    [0, 0x2019],
    [0, 0x2004],
    [0, 0x2004],
    [0, 0x2018],
    [0, 0x2005],
    [0, 0x2005],
    // Frame 2 is empty on both layers; frame 3 has one cel.
    [2, 0x2005],
  ]);
  expect(frameDurations(bytes)).toEqual([100, 80, 1250]);
});

test("each cel is stored cut down to its drawn pixels, at its place on the canvas", () => {
  const cels = chunksOf(encodeAseprite(knight())).filter(
    (chunk) => chunk.type === 0x2005,
  );
  const describe = ({ body }: Chunk) => ({
    layer: body.getUint16(0, true),
    x: body.getInt16(2, true),
    y: body.getInt16(4, true),
    opacity: body.getUint8(6),
    type: body.getUint16(7, true),
    width: body.getUint16(16, true),
    height: body.getUint16(18, true),
    pixels: [
      ...unzlibSync(
        new Uint8Array(body.buffer, body.byteOffset + 20, body.byteLength - 20),
      ),
    ],
  });
  expect(cels.map(describe)).toEqual([
    {
      layer: 0,
      x: 2,
      y: 1,
      opacity: 255,
      type: 2,
      width: 3,
      height: 3,
      pixels: [1, 0, 0, 0, 0, 0, 0, 0, 3],
    },
    {
      layer: 1,
      x: 0,
      y: 0,
      opacity: 255,
      type: 2,
      width: 1,
      height: 1,
      pixels: [2],
    },
    {
      layer: 0,
      x: 5,
      y: 0,
      opacity: 255,
      type: 2,
      width: 1,
      height: 1,
      pixels: [2],
    },
  ]);
});

test("a full 256-colour palette and a blank sprite both export", () => {
  const full = createSprite({
    id: "s",
    name: "full",
    width: 1,
    height: 1,
    palette: Array.from(
      { length: 255 },
      (_, index) => `#${index.toString(16).padStart(2, "0")}00ff`,
    ),
  });
  applyOps(full, [
    {
      type: "set_pixels",
      target: { layer: "L1", frame: "F1" },
      pixels: [{ x: 0, y: 0, color: 255 }],
    },
  ]);
  const reread = decodeAseprite(encodeAseprite(full), {
    id: "c",
    name: "full",
  });
  expect(reread.warnings).toEqual([]);
  expect(reread.sprite.palette).toEqual(full.palette);
  expect([...(reread.sprite.cels.get("L1:F1")?.pixels ?? [])]).toEqual([255]);

  const blank = createSprite({
    id: "s",
    name: "blank",
    width: 3,
    height: 2,
    palette: ["#ffffff"],
  });
  const blankCopy = decodeAseprite(encodeAseprite(blank), {
    id: "c",
    name: "blank",
  });
  expect(blankCopy.warnings).toEqual([]);
  expect(blankCopy.sprite.layers).toEqual(blank.layers);
  expect([...(blankCopy.sprite.cels.get("L1:F1")?.pixels ?? [])]).toEqual(
    new Array(6).fill(0),
  );
});

test("an aseprite export target writes the whole sprite as one file", () => {
  const sprite = knight();
  const rendered = renderExport(sprite, {
    format: "aseprite",
    path: "art/knight.aseprite",
    scale: 4,
    tag: "idle",
  });
  expect(rendered.target).toEqual({
    format: "aseprite",
    path: "art/knight.aseprite",
  });
  expect(rendered.summary).toBe(
    "the whole sprite as a 6x4 Aseprite file with 2 layers, 3 frames and 2 tags",
  );
  expect(rendered.files.map((file) => file.path)).toEqual([
    "art/knight.aseprite",
  ]);
  expect(rendered.files[0].bytes).toEqual(encodeAseprite(sprite));
});

test("linked cels are written as links and read back linked", () => {
  const original = knight();
  applyOps(original, [
    { type: "link_cels", layer: "L1", frames: ["F1", "F3"] },
  ]);
  const { sprite, warnings } = decodeAseprite(encodeAseprite(original), {
    id: "copy",
    name: "knight",
  });
  expect(warnings).toEqual([]);
  const first = sprite.cels.get(celKey({ layer: "L1", frame: "F1" }));
  expect(sprite.cels.get(celKey({ layer: "L1", frame: "F3" }))).toBe(first);
  expect([...(first?.pixels ?? [])]).toEqual([
    ...(original.cels.get(celKey({ layer: "L1", frame: "F1" }))?.pixels ?? []),
  ]);
  expect(sprite.cels.get(celKey({ layer: "L1", frame: "F2" }))).not.toBe(first);
});

test("groups and blend modes are written and read back", () => {
  const original = knight();
  applyOps(original, [
    { type: "add_layer", name: "Body", group: true },
    { type: "add_layer", name: "Arm", parent: "L3" },
    { type: "move_layer", layer: "L1", index: 1, parent: "L3" },
    { type: "update_layer", layer: "L3", opacity: 0.6, blendMode: "screen" },
    { type: "update_layer", layer: "L4", blendMode: "multiply" },
    {
      type: "set_pixels",
      target: { layer: "L4", frame: "F2" },
      pixels: [{ x: 0, y: 0, color: 2 }],
    },
  ]);
  const { sprite, warnings } = decodeAseprite(encodeAseprite(original), {
    id: "s",
    name: "knight",
  });
  expect(warnings).toEqual([]);
  const shape = (layers: typeof original.layers) =>
    // The file says all its groups are composited separately, as this one is.
    layers.map(({ id, parent, isolated, ...rest }) => ({
      ...rest,
      parent: layers.find((layer) => layer.id === parent)?.name,
    }));
  expect(shape(sprite.layers)).toEqual(shape(original.layers));
  expect(sprite.layers.map((layer) => layer.name)).toEqual([
    "Shadow / 그림자",
    "Layer 1",
    "Arm",
    "Body",
  ]);
  for (const frame of original.frames) {
    expect([...flattenFrame(sprite, frame.id)]).toEqual([
      ...flattenFrame(original, frame.id),
    ]);
  }
});

test("the export says which groups Aseprite will show differently", () => {
  const sprite = knight();
  applyOps(sprite, [
    { type: "add_layer", name: "Light", group: true },
    { type: "add_layer", name: "Glow", parent: "L3" },
    { type: "update_layer", layer: "L4", blendMode: "screen" },
  ]);
  const summary = () =>
    renderExport(sprite, { format: "aseprite", path: "a.aseprite" }).summary;
  // On its own the group is written as one that only gathers its layers.
  expect(encodeAseprite(sprite)[14]).toBe(1);
  expect(summary()).not.toContain("Light");
  applyOps(sprite, [
    { type: "add_layer", name: "Ghost", group: true },
    { type: "update_layer", layer: "L5", opacity: 0.5 },
  ]);
  expect(encodeAseprite(sprite)[14]).toBe(3);
  expect(summary()).toContain('blend modes inside "Light"');
});

function manyColours(mode: "rgb" | "grayscale"): Sprite {
  const sprite = createSprite({
    id: "s",
    name: "many",
    width: 32,
    height: 16,
    palette: ["#ff0000"],
    colorMode: mode,
  });
  const pixels = [];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 32; x++) {
      // 512 different colours; in grayscale, 256 greys at two alphas.
      const grey = (y * 32 + x) % 256;
      pixels.push({
        x,
        y,
        color:
          mode === "rgb"
            ? packRgba(x * 8, y * 16, (x * y) % 256)
            : packRgba(grey, grey, grey, y < 8 ? 255 : 128),
      });
    }
  }
  applyOps(sprite, [
    { type: "set_pixels", target: { layer: "L1", frame: "F1" }, pixels },
  ]);
  return sprite;
}

test("an rgb sprite exports as RGBA and reads back with every colour", () => {
  const original = manyColours("rgb");
  const bytes = encodeAseprite(original);
  expect(bytes[12] | (bytes[13] << 8)).toBe(32);
  const { sprite, warnings } = decodeAseprite(bytes, { id: "s", name: "many" });
  expect(warnings).toEqual([]);
  expect(sprite.colorMode).toBe("rgb");
  expect(sprite.palette.colors).toEqual(original.palette.colors);
  expect(sprite.cels.get(celKey({ layer: "L1", frame: "F1" }))?.pixels).toEqual(
    original.cels.get(celKey({ layer: "L1", frame: "F1" }))?.pixels,
  );
});

test("a grayscale sprite exports as grey and alpha and reads back the same", () => {
  const original = manyColours("grayscale");
  const bytes = encodeAseprite(original);
  expect(bytes[12] | (bytes[13] << 8)).toBe(16);
  const { sprite } = decodeAseprite(bytes, { id: "s", name: "many" });
  expect(sprite.colorMode).toBe("grayscale");
  expect(flattenFrame(sprite, "F1")).toEqual(flattenFrame(original, "F1"));
});

test("reference layers are written as reference layers and read back", () => {
  const original = knight();
  applyOps(original, [
    { type: "update_layer", layer: "L2", reference: true, visible: true },
  ]);
  const { sprite } = decodeAseprite(encodeAseprite(original), {
    id: "s",
    name: "knight",
  });
  expect(sprite.layers.map((layer) => layer.reference === true)).toEqual([
    false,
    true,
  ]);
  // Exports leave the reference out.
  expect(flattenFrame(sprite, "F1")).toEqual(
    flattenFrame({ ...original, layers: [original.layers[0]] }, "F1"),
  );
});

test("slices with nine-slice centres, pivots and colours survive a round trip", () => {
  const original = knight();
  applyOps(original, [
    {
      type: "set_slice",
      name: "body",
      x: -1,
      y: 1,
      width: 5,
      height: 3,
      center: { x: 1, y: 1, width: 3, height: 1 },
      pivot: { x: 2, y: 3 },
      color: "#12ab34",
    },
    { type: "set_slice", name: "hit", x: 0, y: 0, width: 2, height: 2 },
  ]);
  original.slices[0].userData = { text: "torso", color: "#12ab3480" };
  const { sprite, warnings } = decodeAseprite(encodeAseprite(original), {
    id: "s",
    name: "knight",
  });
  expect(warnings).toEqual([]);
  expect(sprite.slices).toEqual(
    original.slices.map((slice) => ({ color: "#0000ff", ...slice })),
  );
});

test("tilemap layers are written with their tileset and read back as tilemaps", () => {
  const original = knight();
  applyOps(original, [
    { type: "add_tileset", name: "Bricks", tileWidth: 2, tileHeight: 2 },
    { type: "add_layer", name: "Map", tileset: "T1" },
    { type: "set_tile", tileset: "T1", pixels: [1, 2, 2, 1] },
    { type: "set_tile", tileset: "T1", pixels: [3, 0, 0, 3] },
    {
      type: "set_tiles",
      target: { layer: "L3", frame: "F1" },
      cells: [
        { column: 0, row: 0, tile: 1 },
        { column: 2, row: 0, tile: 1 },
        { column: 1, row: 1, tile: 2 },
        { column: 0, row: 1, tile: 1, flipX: true },
      ],
    },
  ]);
  const bytes = encodeAseprite(original);
  const { sprite, warnings } = decodeAseprite(bytes, {
    id: "s",
    name: "knight",
  });
  expect(warnings).toEqual([]);
  expect(sprite.layers[2]).toMatchObject({ name: "Map", tileset: "T1" });
  expect(sprite.tilesets).toEqual(original.tilesets);
  expect(sprite.tilemaps["L3:F1"]).toEqual(original.tilemaps["L3:F1"]);
  for (const frame of ["F1", "F2", "F3"]) {
    expect(flattenFrame(sprite, frame)).toEqual(flattenFrame(original, frame));
  }
});

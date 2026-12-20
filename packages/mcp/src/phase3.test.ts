import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { decodeAseprite, decodePng, encodeGif, encodePng } from "@motif/codecs";
import { type Actor, createSprite, flattenFrame } from "@motif/core";
import { createSession } from "@motif/session";
import { createMotifMcpServer } from "./server";

const AGENT: Actor = { kind: "agent", id: "agent:test", name: "Test agent" };

async function connect() {
  const session = createSession({
    sprite: createSprite({
      id: "s",
      name: "slime",
      width: 8,
      height: 8,
      palette: ["#2d1b2e", "#3fa34d", "#ffffff"],
    }),
  });
  const files = new Map<string, Uint8Array>();
  const server = createMotifMcpServer({
    session,
    actor: () => AGENT,
    files: {
      async write(relativePath, bytes) {
        files.set(relativePath, bytes);
        return `/project/${relativePath}`;
      },
      async read(relativePath) {
        const bytes = files.get(relativePath);
        if (!bytes) {
          throw new Error(`no file ${relativePath}`);
        }
        return bytes;
      },
    },
  });
  const client = new Client({ name: "test", version: "0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as {
      type: string;
      text?: string;
      mimeType?: string;
    }[];
    return {
      isError: result.isError === true,
      images: content.filter((part) => part.type === "image"),
      text: content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n"),
    };
  };
  return { session, files, call };
}

/** An idle loop: the slime squashes down a row and back, the way an agent would build it. */
async function drawIdle(call: Awaited<ReturnType<typeof connect>>["call"]) {
  await call("paint_grid", {
    label: "slime",
    x: 0,
    y: 0,
    rows: [
      "........",
      "........",
      "..1111..",
      ".122221.",
      ".123221.",
      ".122221.",
      "11111111",
      "........",
    ],
  });
  await call("edit_frames", {
    actions: [
      { type: "add", copyOf: "F1" },
      { type: "add", copyOf: "F1" },
      { type: "add", copyOf: "F1" },
    ],
  });
  await call("transform", {
    label: "squash",
    layer: "L1",
    frame: "F2",
    steps: [{ type: "move", dx: 0, dy: 1, x: 0, y: 0, width: 8, height: 6 }],
  });
  await call("transform", {
    label: "squash more",
    layer: "L1",
    frame: "F3",
    steps: [{ type: "move", dx: 0, dy: 1, x: 0, y: 0, width: 8, height: 6 }],
  });
  await call("edit_frames", {
    actions: [
      { type: "set_tag", name: "idle", fromFrame: "F1", toFrame: "F4" },
    ],
  });
}

test("contact_sheet shows every frame of a tag in one image", async () => {
  const { call } = await connect();
  await drawIdle(call);
  const sheet = await call("contact_sheet", { tag: "idle" });
  expect(sheet.isError).toBe(false);
  expect(sheet.images).toHaveLength(1);
  expect(sheet.images[0].mimeType).toBe("image/png");
  expect(sheet.text).toContain("4 frames");
  expect(sheet.text).toContain(
    "F1 (100 ms), F2 (100 ms), F3 (100 ms), F4 (100 ms)",
  );
  expect(sheet.text).toContain("Cyan outlines");
});

test("analyze reports motion, identical frames and stray pixels", async () => {
  const { call } = await connect();
  await drawIdle(call);
  await call("draw", {
    label: "speck",
    layer: "L1",
    frame: "F4",
    shapes: [{ type: "pixels", color: 3, points: [[7, 0]] }],
  });
  const report = await call("analyze", { tag: "idle" });
  expect(report.isError).toBe(false);
  expect(report.text).toContain("F2 → F3: identical");
  expect(report.text).toContain("F4 → F1 (loop back to start)");
  expect(report.text).toContain("stray pixels (nothing around them): (7,0)");
  expect(report.text).toContain("Every palette colour is used.");
});

test("screenshot compareTo outlines the difference from another frame", async () => {
  const { call } = await connect();
  await drawIdle(call);
  const shot = await call("screenshot", { frame: "F2", compareTo: "F1" });
  expect(shot.isError).toBe(false);
  expect(shot.text).toContain("differ from F1");
  const missing = await call("screenshot", { frame: "F2", compareTo: "F9" });
  expect(missing.isError).toBe(true);
});

test("remembered exports are kept in the document and re-run with no arguments", async () => {
  const { call, files, session } = await connect();
  await drawIdle(call);
  const gif = await call("export", {
    format: "gif",
    path: "assets/slime.gif",
    tag: "idle",
    scale: 4,
    remember: true,
  });
  expect(gif.isError).toBe(false);
  expect(gif.text).toContain(
    "4 frames as a looping 32x32 GIF, 400 ms per loop",
  );
  expect(gif.text).toContain("Remembered gif");
  const bytes = files.get("assets/slime.gif");
  expect(bytes && new TextDecoder().decode(bytes.subarray(0, 6))).toBe(
    "GIF89a",
  );

  await call("export", {
    format: "spritesheet",
    path: "assets/slime.png",
    tag: "idle",
    remember: true,
  });
  expect(
    session.getSprite().exportTargets.map((target) => target.path),
  ).toEqual(["assets/slime.gif", "assets/slime.png"]);

  files.clear();
  const rerun = await call("export");
  expect(rerun.isError).toBe(false);
  expect([...files.keys()].sort()).toEqual([
    "assets/slime.gif",
    "assets/slime.json",
    "assets/slime.png",
  ]);

  const forgot = await call("export", {
    path: "assets/slime.gif",
    forget: true,
  });
  expect(forgot.text).toContain("No longer exporting to assets/slime.gif");
  expect(session.getSprite().exportTargets).toHaveLength(1);

  // Remembering is an edit like any other, so the user can revert it.
  const history = session.getHistory();
  expect(history.at(-1)?.label).toBe("Forget export assets/slime.gif");
});

test("export with nothing remembered says how to remember one", async () => {
  const { call } = await connect();
  const result = await call("export");
  expect(result.isError).toBe(true);
  expect(result.text).toContain("remember: true");
});

test("open_file refuses formats it cannot read", async () => {
  const { call, files } = await connect();
  files.set("art/hero.txt", new Uint8Array([1, 2, 3]));
  const result = await call("open_file", { path: "art/hero.txt" });
  expect(result.isError).toBe(true);
  expect(result.text).toContain(
    'Motif opens .aseprite, .ase, .pxo, .png and .gif files; "hero.txt" is none of those.',
  );
});

/** A 4x2 sheet of two 2x2 frames: all red, then all blue. */
function twoFrameSheet(): Uint8Array {
  const rgba = new Uint8Array(4 * 2 * 4);
  for (let pixel = 0; pixel < 8; pixel++) {
    rgba.set(pixel % 4 < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], pixel * 4);
  }
  return encodePng(rgba, 4, 2);
}

test("open_file opens a PNG as one image, or as a sheet when given a frame size", async () => {
  const { call, files, session } = await connect();
  files.set("art/hero.png", twoFrameSheet());

  const still = await call("open_file", { path: "art/hero.png" });
  expect(still.isError).toBe(false);
  expect(still.text).toBe(
    "Opened art/hero.png: 4x2, 1 layers, 1 frames, 0 tags, 2 colours. Call get_document for the details.",
  );
  expect(session.getSprite().name).toBe("hero");

  const sheet = await call("open_file", {
    path: "art/hero.png",
    frameWidth: 2,
    frameHeight: 2,
  });
  expect(sheet.text).toBe(
    "Opened art/hero.png, cut into frames by 2x2 frames: 2x2, 1 layers, 2 frames, 0 tags, 2 colours. Call get_document for the details.",
  );
  const sprite = session.getSprite();
  expect(sprite.frames.map((frame) => frame.id)).toEqual(["F1", "F2"]);
  expect([...(sprite.cels.get("L1:F2")?.pixels ?? [])]).toEqual([2, 2, 2, 2]);

  const one = await call("open_file", {
    path: "art/hero.png",
    frameWidth: 2,
    frameHeight: 2,
    frameCount: 1,
  });
  expect(one.text).toContain("1 frames");
});

test("open_file cuts a sheet by the frame data beside it, or named", async () => {
  const { call, files, session } = await connect();
  await drawIdle(call);
  await call("export", {
    format: "spritesheet",
    path: "assets/slime.png",
    scale: 2,
    columns: 2,
  });
  const drawn = session.getSprite();
  const frames = drawn.frames.map((frame) => flattenFrame(drawn, frame.id));

  // The .json Motif wrote beside the sheet is found without being asked for.
  const opened = await call("open_file", { path: "assets/slime.png" });
  expect(opened.isError).toBe(false);
  expect(opened.text).toStartWith(
    "Opened assets/slime.png, cut into frames by the frame data in assets/slime.json: 8x8, 1 layers, 4 frames, 1 tags,",
  );
  const sprite = session.getSprite();
  expect(sprite.tags).toEqual(drawn.tags);
  expect(sprite.frames).toEqual(drawn.frames);
  sprite.frames.forEach((frame, index) => {
    expect(flattenFrame(sprite, frame.id)).toEqual(frames[index]);
  });

  // Frame data kept elsewhere is named; a .json beside the image that is something else is ignored.
  files.set(
    "data/frames.json",
    files.get("assets/slime.json") ?? new Uint8Array(),
  );
  files.set("assets/slime.json", new TextEncoder().encode('{"name":"slime"}'));
  const plain = await call("open_file", { path: "assets/slime.png" });
  expect(plain.text).toStartWith(
    "Opened assets/slime.png: 32x32, 1 layers, 1 frames",
  );
  const named = await call("open_file", {
    path: "assets/slime.png",
    frameData: "data/frames.json",
  });
  expect(named.text).toStartWith(
    "Opened assets/slime.png, cut into frames by the frame data in data/frames.json: 8x8,",
  );
});

test("open_file says which sheet arguments do not go together", async () => {
  const { call, files } = await connect();
  files.set("art/hero.png", twoFrameSheet());
  const open = async (args: Record<string, unknown>) =>
    (await call("open_file", { path: "art/hero.png", ...args })).text;
  expect(await open({ frameWidth: 2 })).toContain(
    "A sprite sheet needs both frameWidth and frameHeight.",
  );
  expect(await open({ frameCount: 2 })).toContain(
    "frameCount goes with frameWidth and frameHeight.",
  );
  expect(
    await open({ frameWidth: 2, frameHeight: 2, frameData: "art/hero.json" }),
  ).toContain("Give either a frame size or frameData, not both.");
  expect(await open({ frameWidth: 3, frameHeight: 3 })).toContain(
    "Frames of 3x3 do not fit in this 4x2 image.",
  );
});

test("an aseprite export holds the whole sprite and opens again as it was", async () => {
  const { call, files, session } = await connect();
  await drawIdle(call);
  const before = session.getSprite();
  const pictures = before.frames.map((frame) => flattenFrame(before, frame.id));

  const exported = await call("export", {
    format: "aseprite",
    path: "art/slime.aseprite",
    remember: true,
  });
  expect(exported.isError).toBe(false);
  expect(exported.text).toContain(
    "Wrote the whole sprite as a 8x8 Aseprite file with 1 layer, 4 frames and 1 tag: /project/art/slime.aseprite",
  );
  expect(exported.text).toContain("Remembered aseprite → art/slime.aseprite");
  expect(
    decodeAseprite(files.get("art/slime.aseprite") ?? new Uint8Array(), {
      id: "copy",
      name: "slime",
    }).warnings,
  ).toEqual([]);

  const reopened = await call("open_file", { path: "art/slime.aseprite" });
  expect(reopened.isError).toBe(false);
  const after = session.getSprite();
  expect(after.palette).toEqual(before.palette);
  expect(after.layers).toEqual(before.layers);
  expect(after.frames).toEqual(before.frames);
  expect(after.tags).toEqual(before.tags);
  after.frames.forEach((frame, index) => {
    expect(flattenFrame(after, frame.id)).toEqual(pictures[index]);
  });
});

/** 8x8 pixel art drawn at 12 screen pixels a pixel, with a little noise, as a generator would. */
function blownUpArt(): { png: Uint8Array; art: number[] } {
  const colors = [
    [30, 30, 60],
    [220, 60, 60],
    [250, 220, 90],
  ];
  const art = Array.from({ length: 64 }, (_, pixel) => {
    const x = pixel % 8;
    const y = Math.floor(pixel / 8);
    return (x * 3 + y * 5 + ((x * y) % 3)) % 3;
  });
  const size = 96;
  const rgba = new Uint8Array(size * size * 4);
  let state = 7;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const color = colors[art[Math.floor(y / 12) * 8 + Math.floor(x / 12)]];
      state = (state * 1103515245 + 12345) >>> 0;
      const noise = (state % 13) - 6;
      rgba.set(
        [color[0] + noise, color[1] + noise, color[2] + noise, 255],
        (y * size + x) * 4,
      );
    }
  }
  return { png: encodePng(rgba, size, size), art };
}

test("open_file restores the pixel grid of pixel art drawn larger", async () => {
  const { call, files, session } = await connect();
  const { png, art } = blownUpArt();
  files.set("art/generated.png", png);

  const result = await call("open_file", {
    path: "art/generated.png",
    restoreGrid: true,
  });
  expect(result.isError).toBe(false);
  expect(result.text).toContain(
    "Restored the pixel grid of art/generated.png: 96x96 screen pixels became 8x8 art pixels, 12.0 screen pixels each",
  );
  expect(result.text).toContain("8x8, 1 layers, 1 frames, 0 tags, 3 colours");
  const sprite = session.getSprite();
  const pixels = [...(sprite.cels.get("L1:F1")?.pixels ?? [])];
  // Same picture, whatever palette order the import chose.
  const mapping = new Map<number, number>();
  pixels.forEach((index, pixel) => {
    mapping.set(art[pixel], mapping.get(art[pixel]) ?? index);
    expect(index).toBe(mapping.get(art[pixel]) ?? -1);
  });
  expect(new Set(mapping.values()).size).toBe(3);

  const sized = await call("open_file", {
    path: "art/generated.png",
    restoreGrid: true,
    targetWidth: 8,
    targetHeight: 8,
    maxColors: 2,
  });
  expect(sized.text).toContain("8x8, 1 layers, 1 frames, 0 tags, 2 colours");
});

test("open_file opens a GIF as an animation, restored on one grid", async () => {
  const { call, files, session } = await connect();
  const still = decodePng(blownUpArt().png);
  // The second frame is the first upside down.
  const flipped = new Uint8ClampedArray(still.rgba.length);
  const stride = still.width * 4;
  for (let row = 0; row < still.height; row++) {
    flipped.set(
      still.rgba.subarray(row * stride, (row + 1) * stride),
      (still.height - 1 - row) * stride,
    );
  }
  files.set(
    "art/walk.gif",
    encodeGif(
      [
        { rgba: new Uint8ClampedArray(still.rgba), durationMs: 70 },
        { rgba: flipped, durationMs: 70 },
      ],
      still.width,
      still.height,
    ),
  );
  const plain = await call("open_file", { path: "art/walk.gif" });
  expect(plain.text).toContain("96x96, 1 layers, 2 frames");
  const result = await call("open_file", {
    path: "art/walk.gif",
    restoreGrid: true,
  });
  expect(result.text).toContain("became 8x8 art pixels");
  expect(result.text).toContain("8x8, 1 layers, 2 frames");
  expect(session.getSprite().frames.map((frame) => frame.durationMs)).toEqual([
    70, 70,
  ]);
});

test("open_file says which restore arguments need restoreGrid", async () => {
  const { call, files } = await connect();
  files.set("art/generated.png", blownUpArt().png);
  const open = async (args: Record<string, unknown>) =>
    (await call("open_file", { path: "art/generated.png", ...args })).text;
  expect(await open({ pixelSize: 12 })).toContain(
    "pixelSize goes with restoreGrid: true.",
  );
  expect(await open({ targetWidth: 8, targetHeight: 8 })).toContain(
    "targetWidth, targetHeight go with restoreGrid: true.",
  );
  expect(
    await open({ restoreGrid: true, frameData: "art/generated.json" }),
  ).toContain("is cut by a frame size, not by frame data");
  expect(await open({ restoreGrid: true, targetWidth: 8 })).toContain(
    "Give both targetWidth and targetHeight, or neither.",
  );
});

test("open_file restores a sheet's frames on one grid", async () => {
  const { call, files, session } = await connect();
  // The 8x8 art drawn at 12 px is 96 px wide: as a sheet of two 48 px frames, each 4 art pixels.
  files.set("art/generated.png", blownUpArt().png);
  const result = await call("open_file", {
    path: "art/generated.png",
    restoreGrid: true,
    frameWidth: 48,
    frameHeight: 96,
  });
  expect(result.isError).toBe(false);
  expect(result.text).toContain("4x8, 1 layers, 2 frames");
  expect(session.getSprite().frames).toHaveLength(2);
});

test("edit_frames moves frames, links cels and sets tag directions", async () => {
  const { call, session } = await connect();
  const edited = await call("edit_frames", {
    actions: [
      { type: "add", copyOf: "F1", linked: true },
      { type: "add" },
      { type: "move", frame: "F3", index: 0 },
      {
        type: "set_tag",
        name: "hop",
        fromFrame: "F3",
        toFrame: "F2",
        direction: "pingpong",
      },
    ],
  });
  expect(edited.isError).toBe(false);
  expect(edited.text).toContain(
    "Frames in order: F3 (100 ms), F1 (100 ms), F2 (100 ms).",
  );
  const sprite = session.getSprite();
  expect(sprite.cels.get("L1:F2")).toBe(sprite.cels.get("L1:F1"));
  const doc = await call("get_document");
  expect(doc.text).toContain(
    "Linked cels on L1 (drawing on one changes the others): F1=F2",
  );
  expect(doc.text).toContain('"hop" F3..F2 (pingpong)');
  await call("edit_frames", {
    actions: [{ type: "unlink", layer: "L1", frame: "F2" }],
  });
  expect(sprite.cels.get("L1:F2")).not.toBe(sprite.cels.get("L1:F1"));
});

test("an agent switches to rgb, paints any hex colour, reads it back and returns to indexed", async () => {
  const { session, call } = await connect();
  await drawIdle(call);
  const converted = await call("set_color_mode", { mode: "rgb" });
  expect(converted.isError).toBe(false);
  expect(session.getSprite().colorMode).toBe("rgb");
  const drawn = await call("draw", {
    label: "spark",
    frame: "F1",
    shapes: [{ type: "pixels", color: "#ff8800", points: [[0, 0]] }],
  });
  expect(drawn.isError).toBe(false);
  const read = await call("read_pixels", {
    x: 0,
    y: 0,
    width: 8,
    height: 3,
    frame: "F1",
  });
  expect(read.text).toContain("#ff8800");
  const back = await call("set_color_mode", { mode: "indexed" });
  expect(back.isError).toBe(false);
  const sprite = session.getSprite();
  expect(sprite.colorMode).toBe("indexed");
  expect(sprite.palette.colors).toContain("#ff8800");
  const indexedHex = await call("draw", {
    label: "bad",
    frame: "F1",
    shapes: [{ type: "pixels", color: "#123456", points: [[1, 0]] }],
  });
  expect(indexedHex.isError).toBe(true);
});

test("sheet export options reach the file and are remembered", async () => {
  const { files, call } = await connect();
  await drawIdle(call);
  const result = await call("export", {
    format: "spritesheet",
    path: "out/idle.png",
    trim: true,
    padding: 1,
    layout: "packed",
    mergeDuplicates: true,
    remember: true,
  });
  expect(result.isError).toBe(false);
  expect(result.text).toContain(
    "packed, trimmed, 1px padding, duplicates merged",
  );
  const json = JSON.parse(
    new TextDecoder().decode(files.get("out/idle.json")),
  ) as { frames: { trimmed: boolean; frame: { x: number; y: number } }[] };
  expect(json.frames.every((frame) => frame.trimmed)).toBe(true);
  expect(json.frames[0].frame.x).toBeGreaterThanOrEqual(1);
});

test("an agent adds a reference image that exports leave out", async () => {
  const { session, files, call } = await connect();
  const rgba = new Uint8Array(4 * 4 * 4).fill(255);
  files.set("refs/white.png", encodePng(rgba, 4, 4));
  const added = await call("add_reference_image", { path: "refs/white.png" });
  expect(added.isError).toBe(false);
  expect(added.text).toContain("reference layer L2");
  const sprite = session.getSprite();
  expect(sprite.layers[1].reference).toBe(true);
  expect([...flattenFrame(sprite, "F1")].every((value) => value === 0)).toBe(
    true,
  );
  const doc = await call("get_document");
  expect(doc.text).toContain("(reference: not exported)");
});

test("an agent sets a nine-slice and a pivot, and sees them in the document and the sheet", async () => {
  const { files, call } = await connect();
  const set = await call("edit_slices", {
    actions: [
      {
        type: "set",
        name: "panel",
        x: 0,
        y: 0,
        width: 8,
        height: 8,
        center: { x: 2, y: 2, width: 4, height: 4 },
        pivot: { x: 4, y: 8 },
      },
    ],
  });
  expect(set.isError).toBe(false);
  expect(set.text).toContain(
    '"panel" 8x8 at (0, 0), nine-slice center 4x4 at (2, 2), pivot (4, 8)',
  );
  const doc = await call("get_document");
  expect(doc.text).toContain('Slices: "panel" 8x8');
  await call("export", { format: "spritesheet", path: "out/ui.png" });
  const json = JSON.parse(
    new TextDecoder().decode(files.get("out/ui.json")),
  ) as {
    meta: { slices: { name: string }[] };
  };
  expect(json.meta.slices.map((slice) => slice.name)).toEqual(["panel"]);
  const removed = await call("edit_slices", {
    actions: [{ type: "remove", name: "panel" }],
  });
  expect(removed.text).toContain("Slices: none");
});

test("an agent builds a tilemap: a tileset, tiles, placements and a redraw", async () => {
  const { session, call } = await connect();
  const made = await call("edit_tilesets", {
    actions: [
      { type: "add", name: "Ground", tileWidth: 4, tileHeight: 4 },
      {
        type: "set_tile",
        tileset: "T1",
        rows: ["1111", "2222", "2222", "2222"],
      },
    ],
  });
  expect(made.isError).toBe(false);
  expect(made.text).toContain('T1 "Ground" 4x4 px tiles, tiles 1..1');
  const layer = await call("edit_layers", {
    actions: [{ type: "add", name: "Level", tileset: "T1" }],
  });
  expect(layer.isError).toBe(false);
  const placed = await call("edit_tilesets", {
    actions: [
      {
        type: "place",
        layer: "L2",
        cells: [
          { column: 0, row: 1, tile: 1 },
          { column: 1, row: 1, tile: 1 },
        ],
      },
    ],
  });
  expect(placed.isError).toBe(false);
  const grid = await call("read_tiles", { layer: "L2" });
  expect(grid.text).toContain("2x2 cells");
  expect(grid.text).toMatch(/0 +0\n +1 +1/);
  await call("edit_tilesets", {
    actions: [
      {
        type: "place",
        layer: "L2",
        cells: [{ column: 0, row: 0, tile: 1, diagonal: true, flipX: true }],
      },
    ],
  });
  expect((await call("read_tiles", { layer: "L2" })).text).toContain("1xd");
  // Redrawing the tile changes both places.
  await call("edit_tilesets", {
    actions: [
      {
        type: "set_tile",
        tileset: "T1",
        tile: 1,
        rows: ["3333", "2222", "2222", "2222"],
      },
    ],
  });
  const cel = session.getSprite().cels.get("L2:F1")?.pixels;
  expect(cel?.[4 * 8]).toBe(3);
  expect(cel?.[4 * 8 + 4]).toBe(3);
  const tiles = await call("read_tiles", {});
  expect(tiles.text).toContain("Tile 1:");
  const doc = await call("get_document");
  expect(doc.text).toContain("(tilemap of T1)");
  expect(doc.text).toContain("Tilesets: T1");
  const wrong = await call("edit_tilesets", {
    actions: [{ type: "set_tile", tileset: "T1", rows: ["11"] }],
  });
  expect(wrong.isError).toBe(true);
  expect(wrong.text).toContain("are 4x4");
});

test("an agent rotates and scales a region with transform", async () => {
  const { session, call } = await connect();
  await call("paint_grid", { label: "bar", x: 2, y: 3, rows: ["1111"] });
  const turned = await call("transform", {
    label: "stand the bar up",
    steps: [{ type: "rotate", angle: 90, x: 2, y: 2, width: 4, height: 4 }],
  });
  expect(turned.isError).toBe(false);
  const pixels = session.getSprite().cels.get("L1:F1")?.pixels;
  const column = [2, 3, 4, 5].map((y) => pixels?.[y * 8 + 4] ?? -1);
  expect(column.filter((value) => value === 1).length).toBe(4);
  const scaled = await call("transform", {
    label: "double",
    steps: [{ type: "rotate", angle: 0, scaleX: 2, scaleY: 2 }],
  });
  expect(scaled.isError).toBe(false);
});

test("an agent exports a tileset as a PNG grid with the tilemap grids in JSON", async () => {
  const { files, call } = await connect();
  await call("edit_tilesets", {
    actions: [
      { type: "add", tileWidth: 4, tileHeight: 4 },
      {
        type: "set_tile",
        tileset: "T1",
        rows: ["1111", "1..1", "1..1", "1111"],
      },
      {
        type: "set_tile",
        tileset: "T1",
        rows: ["2...", ".2..", "..2.", "...2"],
      },
    ],
  });
  await call("edit_layers", { actions: [{ type: "add", tileset: "T1" }] });
  await call("edit_tilesets", {
    actions: [
      {
        type: "place",
        layer: "L2",
        cells: [
          { column: 1, row: 0, tile: 2, flipX: true },
          { column: 0, row: 1, tile: 1 },
        ],
      },
    ],
  });
  const exported = await call("export", {
    format: "tileset",
    path: "out/tiles.png",
    columns: 2,
  });
  expect(exported.isError).toBe(false);
  expect(exported.text).toContain("2 tiles of tileset T1 as a 8x4 PNG");
  const png = decodePng(files.get("out/tiles.png") ?? new Uint8Array());
  expect([png.width, png.height]).toEqual([8, 4]);
  const json = JSON.parse(
    new TextDecoder().decode(files.get("out/tiles.json")),
  ) as {
    tileset: { tileCount: number; columns: number; image: string };
    tilemaps: { layer: string; cells: number[] }[];
  };
  expect(json.tileset).toMatchObject({
    tileCount: 2,
    columns: 2,
    image: "tiles.png",
  });
  expect(json.tilemaps[0]).toMatchObject({
    layer: "L2",
    cells: [0, 0x20000002, 1, 0],
  });
  const none = await call("export", {
    format: "tileset",
    path: "out/x.png",
    tileset: "T9",
  });
  expect(none.isError).toBe(true);
});

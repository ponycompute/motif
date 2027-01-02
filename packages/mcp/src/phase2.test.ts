import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { type Actor, createSprite } from "@motif/core";
import { createSession } from "@motif/session";
import { createMotifMcpServer } from "./server";

const AGENT: Actor = { kind: "agent", id: "agent:test", name: "Test agent" };

async function connect() {
  const session = createSession({
    sprite: createSprite({
      id: "s",
      name: "hero",
      width: 4,
      height: 2,
      palette: ["#000000", "#ff0000"],
    }),
  });
  const written = new Map<string, Uint8Array>();
  const server = createMotifMcpServer({
    session,
    actor: () => AGENT,
    files: {
      async read(relativePath) {
        const bytes = written.get(relativePath);
        if (!bytes) {
          throw new Error(`no file ${relativePath}`);
        }
        return bytes;
      },
      async write(relativePath, bytes) {
        written.set(relativePath, bytes);
        return `/project/${relativePath}`;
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
    const content = result.content as { type: string; text?: string }[];
    return {
      isError: result.isError === true,
      text: content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n"),
    };
  };
  return { session, written, call };
}

test("transform moves, flips and recolours in one step", async () => {
  const { call } = await connect();
  await call("paint_grid", {
    label: "dots",
    x: 0,
    y: 0,
    rows: ["12..", "...."],
  });
  const moved = await call("transform", {
    label: "rearrange",
    steps: [
      { type: "move", x: 0, y: 0, width: 2, height: 1, dx: 1, dy: 1 },
      { type: "flip", axis: "horizontal" },
      { type: "replace_color", from: 2, to: "1" },
    ],
  });
  expect(moved.text).toContain("T2: changed");
  const read = await call("read_pixels");
  expect(read.text.split("\n").slice(-2)).toEqual(["0  ....", "1  .11."]);
  await call("undo");
  expect((await call("read_pixels")).text.split("\n").slice(-2)).toEqual([
    "0  12..",
    "1  ....",
  ]);
});

test("the palette can grow and be recoloured without losing the drawing", async () => {
  const { call } = await connect();
  await call("paint_grid", { label: "dots", x: 0, y: 0, rows: ["12"] });
  const edited = await call("edit_palette", {
    actions: [
      { type: "add", colors: ["#00ff00"] },
      { type: "set", index: 1, color: "#111111" },
    ],
  });
  expect(edited.text).toBe(
    "T2: changed the palette. The palette now has indices 1..3.",
  );
  await call("draw", {
    label: "green",
    shapes: [{ type: "pixels", color: 3, points: [[2, 0]] }],
  });
  expect((await call("get_document")).text).toContain("  1  1  #111111");
  const blocked = await call("undo", { transactionId: "T2" });
  expect(blocked.isError).toBe(true);
  expect(blocked.text).toContain("revert_conflict");
});

test("an agent can duplicate and merge layers in one step, and hears which colours were added", async () => {
  const { session, call } = await connect();
  await call("paint_grid", {
    label: "body",
    x: 0,
    y: 0,
    rows: ["22..", "22.."],
  });
  const copied = await call("edit_layers", {
    actions: [
      { type: "duplicate", layer: "L1", name: "Glow" },
      { type: "update", layer: "L2", opacity: 0.5, blendMode: "difference" },
    ],
  });
  expect(copied.text).toContain('L1 "Layer 1", L2 "Glow" (50%) (difference).');
  const size = session.getSprite().palette.colors.length;
  const merged = await call("edit_layers", {
    actions: [
      { type: "update", layer: "L2", opacity: 0.25 },
      { type: "merge_down", layer: "L2" },
    ],
  });
  expect(merged.text).toContain('Layers, bottom first: L1 "Layer 1".');
  expect(merged.text).toContain(
    `added the colours it mixed to the palette, as indices ${size}..${size}.`,
  );
  await call("undo", {});
  expect(session.getSprite().layers).toHaveLength(2);
  expect(session.getSprite().palette.colors).toHaveLength(size);
});

test("an agent can build a layered, tagged animation and must then say which cel it means", async () => {
  const { session, call } = await connect();
  await call("paint_grid", {
    label: "body",
    x: 0,
    y: 0,
    rows: ["11..", "11.."],
  });
  const layers = await call("edit_layers", {
    actions: [{ type: "add", name: "Eyes" }],
  });
  expect(layers.text).toContain(
    'Layers, bottom first: L1 "Layer 1", L2 "Eyes".',
  );

  const ambiguous = await call("draw", {
    label: "eye",
    shapes: [{ type: "pixels", color: 2, points: [[0, 0]] }],
  });
  expect(ambiguous.isError).toBe(true);
  expect(ambiguous.text).toContain('say which one with "layer"');

  await call("draw", {
    label: "eye",
    layer: "L2",
    shapes: [{ type: "pixels", color: 2, points: [[0, 0]] }],
  });
  const frames = await call("edit_frames", {
    label: "second frame",
    actions: [
      { type: "add", copyOf: "F1", durationMs: 200 },
      { type: "set_tag", name: "idle", fromFrame: "F1", toFrame: "F2" },
    ],
  });
  expect(frames.text).toContain(
    'Frames in order: F1 (100 ms), F2 (200 ms). Tags: "idle" F1..F2.',
  );
  await call("transform", {
    label: "hop",
    layer: "L1",
    frame: "F2",
    steps: [{ type: "move", dx: 2, dy: 0 }],
  });
  expect(
    (await call("read_pixels", { layer: "L1", frame: "F2" })).text
      .split("\n")
      .slice(-2),
  ).toEqual(["0  ..11", "1  ..11"]);
  expect(
    (await call("read_pixels", { layer: "L2", frame: "F2" })).text
      .split("\n")
      .slice(-2),
  ).toEqual(["0  2...", "1  ...."]);

  const document = await call("get_document");
  expect(document.text).toContain('Tags: "idle" F1..F2');

  await call("undo", { transactionId: "T5" });
  await call("undo", { transactionId: "T4" });
  expect(session.getSprite().frames.map((frame) => frame.id)).toEqual(["F1"]);
});

test("export writes a PNG, or a sprite sheet with its frame data", async () => {
  const { written, call } = await connect();
  await call("paint_grid", { label: "dots", x: 0, y: 0, rows: ["12"] });
  await call("edit_frames", {
    actions: [
      { type: "add", copyOf: "F1" },
      { type: "set_tag", name: "idle", fromFrame: "F1", toFrame: "F2" },
    ],
  });

  const png = await call("export", {
    format: "png",
    path: "assets/hero.png",
    scale: 2,
  });
  expect(png.text).toBe(
    "Wrote frame F1 as a 8x4 PNG: /project/assets/hero.png",
  );
  expect([...(written.get("assets/hero.png") ?? []).slice(1, 4)]).toEqual([
    80, 78, 71,
  ]);

  const sheet = await call("export", {
    format: "spritesheet",
    path: "assets/hero-sheet.png",
    tag: "idle",
  });
  expect(sheet.text).toContain(
    "Wrote 2 frames as a 8x2 sprite sheet with frame data: /project/assets/hero-sheet.png, /project/assets/hero-sheet.json",
  );
  const metadata = JSON.parse(
    new TextDecoder().decode(written.get("assets/hero-sheet.json")),
  );
  expect(metadata.meta.image).toBe("hero-sheet.png");
  expect(
    metadata.frames.map((frame: { frame: unknown }) => frame.frame),
  ).toEqual([
    { x: 0, y: 0, w: 4, h: 2 },
    { x: 4, y: 0, w: 4, h: 2 },
  ]);

  const wrong = await call("export", { format: "png", path: "hero.gif" });
  expect(wrong.isError).toBe(true);
});

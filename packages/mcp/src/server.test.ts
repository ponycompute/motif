import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { type Actor, createSprite } from "@motif/core";
import { createSession } from "@motif/session";
import { createMotifMcpServer } from "./server";

const AGENT: Actor = { kind: "agent", id: "agent:test", name: "Test agent" };
const HUMAN: Actor = { kind: "human", id: "human", name: "You" };

async function connect() {
  const session = createSession({
    sprite: createSprite({
      id: "s",
      name: "Blank",
      width: 8,
      height: 8,
      palette: ["#000000"],
    }),
  });
  const server = createMotifMcpServer({
    session,
    actor: () => AGENT,
    editorUrl: "http://127.0.0.1:1/",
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
      data?: string;
      mimeType?: string;
    }[];
    return {
      isError: result.isError === true,
      content,
      text: content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n"),
    };
  };
  return { session, client, call };
}

test("an agent can set up a sprite, draw, read it back, look at it and undo", async () => {
  const { session, client, call } = await connect();
  expect(client.getInstructions()).toContain("Origin is the top-left pixel");

  const created = await call("new_sprite", {
    name: "Slime",
    width: 6,
    height: 4,
    palette: ["#1a1c2c", "#38b764", "#a7f070"],
  });
  expect(created.text).toContain("6x4 sprite with 3 colours");

  const document = await call("get_document");
  expect(document.text).toContain('Sprite "Slime": 6x4 px');
  expect(document.text).toContain("  2  2  #38b764");
  expect(document.text).toContain("http://127.0.0.1:1/");

  const painted = await call("paint_grid", {
    label: "slime body",
    x: 1,
    y: 1,
    rows: [".11.", "1221", "1111"],
  });
  expect(painted.text).toBe("T1: changed 10 px in x 1..4, y 1..3.");

  const drawn = await call("draw", {
    label: "highlight and ground",
    shapes: [
      { type: "pixels", color: 3, points: [[2, 2]] },
      { type: "line", color: "1", from: [0, 3], to: [5, 3] },
    ],
    preview: true,
  });
  expect(drawn.text).toContain("T2: changed 3 px");
  expect(
    drawn.content.some(
      (part) => part.type === "image" && part.mimeType === "image/png",
    ),
  ).toBe(true);

  const read = await call("read_pixels");
  expect(read.text).toBe(
    [
      "Layer L1, frame F1, x 0..5, y 0..3",
      "palette: . transparent | 1 #1a1c2c | 2 #38b764 | 3 #a7f070",
      "x  012345",
      "0  ......",
      "1  ..11..",
      "2  .1321.",
      "3  111111",
    ].join("\n"),
  );

  const shot = await call("screenshot", { x: 1, y: 1, width: 4, height: 2 });
  const image = shot.content.find((part) => part.type === "image");
  expect(atob(image?.data ?? "").slice(1, 4)).toBe("PNG");
  expect(shot.text).toContain("x 1..4, y 1..2");

  // The human draws over one of the agent's pixels; undoing the agent's edit must not erase it.
  session.submit(HUMAN, {
    label: "eye",
    ops: [
      {
        type: "set_pixels",
        target: { layer: "L1", frame: "F1" },
        pixels: [{ x: 2, y: 1, color: 3 }],
      },
    ],
  });
  const undone = await call("undo", { transactionId: "T1" });
  expect(undone.text).toContain("Reverted T1");
  expect(undone.text).toContain("were left as they are");

  const history = await call("get_history");
  expect(history.text).toContain(
    "T1 edit by you: slime body (10 px, x 1..4, y 1..3) [reverted]",
  );
  expect(history.text).toContain('T3 edit by human "You": eye');
});

test("bad input comes back as a tool error that says how to fix it, and changes nothing", async () => {
  const { session, call } = await connect();
  const ragged = await call("paint_grid", {
    label: "x",
    x: 0,
    y: 0,
    rows: ["11", "1"],
  });
  expect(ragged.isError).toBe(true);
  expect(ragged.text).toContain(
    "invalid_grid: Row 1 has 1 cells but row 0 has 2",
  );

  const colour = await call("draw", {
    label: "x",
    shapes: [
      { type: "fill", color: 1, x: 0, y: 0 },
      { type: "fill", color: 5, x: 0, y: 0 },
    ],
  });
  expect(colour.isError).toBe(true);
  expect(colour.text).toContain("invalid_color");
  expect(session.getHistory()).toEqual([]);

  const nothing = await call("undo");
  expect(nothing.text).toBe("You have no edits left to undo.");
});

test("resize_canvas keeps the drawing where the anchor says and is undoable", async () => {
  const { session, call } = await connect();
  const painted = await call("paint_grid", {
    label: "dot",
    x: 0,
    y: 7,
    rows: ["1"],
  });
  expect(painted.isError).toBe(false);
  const resized = await call("resize_canvas", {
    width: 12,
    height: 10,
    anchor: "bottom",
  });
  expect(resized.isError).toBe(false);
  expect(resized.text).toBe(
    "T2: resized the canvas to 12x10. It was 8x8; the drawing is anchored bottom.",
  );
  const sprite = session.getSprite();
  expect(sprite.width).toBe(12);
  // The bottom-left pixel moved right by 2 and down by 2.
  expect(sprite.cels.get("L1:F1")?.pixels[9 * 12 + 2]).toBe(1);

  const unchanged = await call("resize_canvas", { width: 12, height: 10 });
  expect(unchanged.text).toContain("already 12x10");

  await call("undo");
  expect(session.getSprite().width).toBe(8);
  expect(session.getSprite().cels.get("L1:F1")?.pixels[7 * 8]).toBe(1);
});

test("everything drawn for one request comes back in one undo", async () => {
  const { session, client, call } = await connect();
  const { tools } = await client.listTools();
  const edits = tools.filter((tool) => tool.inputSchema.properties?.task);
  expect(edits.map((tool) => tool.name).sort()).toEqual([
    "adjust_colors",
    "draw",
    "edit_frames",
    "edit_layers",
    "edit_palette",
    "edit_slices",
    "edit_tilesets",
    "paint_grid",
    "resize_canvas",
    "set_color_mode",
    "transform",
  ]);

  const task = "red roof";
  await call("edit_palette", {
    task,
    actions: [{ type: "add", colors: ["#ff0000"] }],
  });
  await call("draw", {
    label: "roof",
    task,
    shapes: [{ type: "line", color: 2, from: [0, 0], to: [7, 0] }],
  });
  session.submit(HUMAN, {
    label: "Pencil",
    ops: [
      {
        type: "set_pixels",
        target: { layer: "L1", frame: "F1" },
        pixels: [{ x: 3, y: 5, color: 1 }],
      },
    ],
  });
  const history = await call("get_history");
  expect(history.text).toContain('[task "red roof"]');

  const undone = await call("undo", { wholeTask: true });
  expect(undone.text).toContain("Reverted T1, T2: restored 8 px.");
  expect(session.getSprite().palette.colors).toHaveLength(2);
  const pixels = [...(session.getSprite().cels.get("L1:F1")?.pixels ?? [])];
  expect(pixels.flatMap((color, at) => (color ? [[at, color]] : []))).toEqual([
    [5 * 8 + 3, 1],
  ]);
});

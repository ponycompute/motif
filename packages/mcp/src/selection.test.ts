import { expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createSprite } from "@motif/core";
import { createSession } from "@motif/session";
import { createMotifMcpServer } from "./server";

async function connect() {
  const session = createSession({
    sprite: createSprite({
      id: "s",
      name: "s",
      width: 6,
      height: 3,
      palette: ["#000000", "#ff0000"],
    }),
  });
  const server = createMotifMcpServer({
    session,
    actor: () => ({ kind: "agent", id: "agent:test", name: "Test agent" }),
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
      text: content.map((part) => part.text ?? "").join("\n"),
    };
  };
  const grid = async () =>
    (await call("read_pixels")).text.split("\n").slice(-3);
  return { session, call, grid };
}

test("without an editor there is no selection, and clipping to it is refused", async () => {
  const { call, grid } = await connect();
  expect((await call("get_selection")).text).toContain("No editor is open");
  const refused = await call("draw", {
    label: "fill",
    clipToSelection: true,
    shapes: [{ type: "fill", color: 1, x: 0, y: 0 }],
  });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("nothing selected");
  expect(await grid()).toEqual(["0  ......", "1  ......", "2  ......"]);
});

test("the agent sees what the user selected and can keep its edits inside it", async () => {
  const { session, call, grid } = await connect();
  await call("paint_grid", {
    label: "base",
    x: 0,
    y: 0,
    rows: ["111111", "111111", "111111"],
  });
  session.setPresence({
    layer: "L1",
    frame: "F1",
    color: 2,
    selection: { x: 1, y: 1, width: 3, height: 2 },
  });

  const selection = await call("get_selection");
  expect(selection.text).toContain(
    "Active layer: L1. Active frame: F1. Painting with palette index 2.",
  );
  expect(selection.text).toContain(
    "Selection: x 1..3, y 1..2 (x 1, y 1, width 3, height 2).",
  );
  expect(selection.text.split("\n").slice(-2)).toEqual(["1  111", "2  111"]);

  await call("draw", {
    label: "recolour",
    clipToSelection: true,
    shapes: [{ type: "fill", color: 2, x: 2, y: 1 }],
  });
  expect(await grid()).toEqual(["0  111111", "1  122211", "2  122211"]);

  await call("paint_grid", {
    label: "stamp",
    clipToSelection: true,
    x: 0,
    y: 0,
    rows: ["......", "......", "......"],
  });
  expect(await grid()).toEqual(["0  111111", "1  1...11", "2  1...11"]);

  await call("transform", {
    label: "swap",
    clipToSelection: true,
    steps: [{ type: "replace_color", from: 1, to: 2 }],
  });
  expect(await grid()).toEqual(["0  111111", "1  1...11", "2  1...11"]);

  session.setPresence({ layer: "L1", frame: "F1", color: 2, selection: null });
  expect((await call("get_selection")).text).toContain("Nothing is selected.");
});

test("edits stay out of the holes of a selection that is not a whole box", async () => {
  const { session, call, grid } = await connect();
  session.setPresence({
    layer: "L1",
    frame: "F1",
    color: 1,
    // Everything but the middle two pixels, as after inverting a selection.
    selection: {
      x: 1,
      y: 0,
      width: 4,
      height: 3,
      mask: Uint8Array.from([1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1]),
    },
  });
  expect((await call("get_selection")).text.split("\n").slice(-3)).toEqual([
    "0  ####",
    "1  #--#",
    "2  ####",
  ]);
  await call("draw", {
    label: "fill",
    clipToSelection: true,
    shapes: [{ type: "fill", color: 1, x: 0, y: 0 }],
  });
  expect(await grid()).toEqual(["0  .1111.", "1  .1..1.", "2  .1111."]);
});

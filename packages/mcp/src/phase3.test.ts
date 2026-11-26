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
  files.set("art/hero.png", new Uint8Array([1, 2, 3]));
  const result = await call("open_file", { path: "art/hero.png" });
  expect(result.isError).toBe(true);
  expect(result.text).toContain(".aseprite, .ase and .pxo");
});

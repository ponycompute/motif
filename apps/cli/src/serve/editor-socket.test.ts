import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { bytesToBase64, createSprite } from "@motif/core";
import { createSession, type ServerMessage } from "@motif/session";
import type { WebSocket } from "ws";
import { createEditorSockets } from "./editor-socket";

function fakeSocket() {
  const received: ServerMessage[] = [];
  const handlers = new Map<string, (data?: unknown) => void>();
  const socket = {
    send: (data: string) => received.push(JSON.parse(data)),
    on: (event: string, handler: (data?: unknown) => void) =>
      handlers.set(event, handler),
    close: () => {},
  };
  return {
    socket: socket as unknown as WebSocket,
    received,
    message: (value: object) =>
      handlers.get("message")?.(Buffer.from(JSON.stringify(value))),
  };
}

test("an editor can open a Pixelorama file, and every editor gets the new document", async () => {
  const session = createSession({
    sprite: createSprite({
      id: "s",
      name: "old",
      width: 4,
      height: 4,
      palette: [],
    }),
  });
  const sockets = createEditorSockets(session);
  const opener = fakeSocket();
  const watcher = fakeSocket();
  sockets.add(opener.socket);
  sockets.add(watcher.socket);

  const bytes = await readFile(
    path.resolve(
      import.meta.dir,
      "../../../../packages/codecs/test-fixtures/pixelorama/animated_layer_effect.pxo",
    ),
  );
  opener.message({
    type: "open_file",
    name: "animated_layer_effect.pxo",
    data: bytesToBase64(new Uint8Array(bytes)),
  });

  expect(session.getSprite().name).toBe("animated_layer_effect");
  const [snapshot, opened] = opener.received.slice(1);
  expect(snapshot.type).toBe("snapshot");
  expect(opened).toMatchObject({
    type: "opened",
    name: "animated_layer_effect.pxo",
  });
  expect(watcher.received.map((message) => message.type)).toEqual([
    "snapshot",
    "snapshot",
  ]);
});

test("a file Motif cannot read is rejected and the document stays", () => {
  const session = createSession({
    sprite: createSprite({
      id: "s",
      name: "old",
      width: 4,
      height: 4,
      palette: [],
    }),
  });
  const sockets = createEditorSockets(session);
  const editor = fakeSocket();
  sockets.add(editor.socket);
  editor.message({ type: "open_file", name: "hero.aseprite", data: "AQID" });
  expect(session.getSprite().name).toBe("old");
  expect(editor.received.at(-1)).toMatchObject({ type: "rejected" });
});

test("an editor can start a new sprite, keeping the palette or not", () => {
  const session = createSession({
    sprite: createSprite({
      id: "s",
      name: "old",
      width: 4,
      height: 4,
      palette: ["#123456"],
    }),
  });
  const sockets = createEditorSockets(session);
  const editor = fakeSocket();
  sockets.add(editor.socket);

  editor.message({
    type: "new_sprite",
    name: "Hero",
    width: 48,
    height: 24,
    keepPalette: true,
  });
  const kept = session.getSprite();
  expect([kept.name, kept.width, kept.height]).toEqual(["Hero", 48, 24]);
  expect(kept.palette.colors.slice(1)).toEqual(["#123456"]);
  expect(editor.received.at(-1)?.type).toBe("snapshot");

  editor.message({
    type: "new_sprite",
    width: 8,
    height: 8,
    keepPalette: false,
  });
  expect(session.getSprite().palette.colors.length).toBeGreaterThan(10);

  editor.message({
    type: "new_sprite",
    width: 0,
    height: 8,
    keepPalette: false,
  });
  expect(editor.received.at(-1)).toMatchObject({ type: "rejected" });
  expect(session.getSprite().width).toBe(8);
});

import { expect, test } from "bun:test";
import { createSprite, getCel, serializeSprite } from "@motif/core";
import {
  createSession,
  type ServerMessage,
  summarizeTransaction,
  toWirePatches,
} from "@motif/session";
import {
  createDocumentClient,
  type DocumentClient,
  type SocketLike,
} from "./document-client";

const TARGET = { layer: "L1", frame: "F1" };

function pixels(client: DocumentClient): number[] {
  const { sprite } = client.getState();
  if (!sprite) {
    throw new Error("The client has no document yet.");
  }
  return [...getCel(sprite, TARGET).pixels];
}

test("a stroke stays pending until the server commits it, then becomes part of the document", () => {
  const session = createSession({
    sprite: createSprite({
      id: "s",
      name: "s",
      width: 2,
      height: 1,
      palette: ["#000000"],
    }),
  });
  const sent: string[] = [];
  const socket: SocketLike = {
    onopen: null,
    onclose: null,
    onmessage: null,
    send: (data) => sent.push(data),
  };
  const deliver = (message: ServerMessage) =>
    socket.onmessage?.({ data: JSON.stringify(message) });
  const client = createDocumentClient({ createSocket: () => socket });

  socket.onopen?.();
  deliver({
    type: "snapshot",
    sprite: serializeSprite(session.getSprite()),
    history: [],
    seq: 0,
  });
  expect(client.getState().status).toBe("open");

  client.submitStroke("Pencil", TARGET, [{ x: 1, y: 0, color: 1 }]);
  const submitted = JSON.parse(sent[0]);
  expect(client.getState().pending.map((stroke) => stroke.clientRef)).toEqual([
    submitted.clientRef,
  ]);
  expect(pixels(client)).toEqual([0, 0]);

  const transaction = session.submit(
    { kind: "human", id: "human", name: "You" },
    { label: "Pencil", ops: submitted.ops },
  );
  if (!transaction) {
    throw new Error("The stroke should have changed a pixel.");
  }
  deliver({
    type: "committed",
    transaction: summarizeTransaction(transaction, false),
    patches: toWirePatches(transaction.patches),
    clientRef: submitted.clientRef,
  });
  const state = client.getState();
  expect(state.pending).toEqual([]);
  expect(pixels(client)).toEqual([0, 1]);
  expect(state.history.map((entry) => entry.id)).toEqual(["T1"]);
  expect(state.remoteChange).toBeNull();
});

test("opening a file sends it to the server and keeps what could not be carried over", () => {
  const sent: string[] = [];
  const socket: SocketLike = {
    onopen: null,
    onclose: null,
    onmessage: null,
    send: (data) => sent.push(data),
  };
  const client = createDocumentClient({ createSocket: () => socket });

  client.openFile("hero.aseprite", new Uint8Array([1, 2, 3]));
  expect(sent).toEqual([]);
  expect(client.getState().lastError).toContain("Not connected");

  socket.onopen?.();
  client.openFile("hero.aseprite", new Uint8Array([1, 2, 3]));
  expect(JSON.parse(sent[0])).toEqual({
    type: "open_file",
    name: "hero.aseprite",
    data: "AQID",
  });

  socket.onmessage?.({
    data: JSON.stringify({
      type: "opened",
      name: "hero.aseprite",
      warnings: ["Blend modes became normal."],
    } satisfies ServerMessage),
  });
  expect(client.getState().opened).toEqual({
    name: "hero.aseprite",
    warnings: ["Blend modes became normal."],
  });
  client.dismissOpened();
  expect(client.getState().opened).toBeNull();
});

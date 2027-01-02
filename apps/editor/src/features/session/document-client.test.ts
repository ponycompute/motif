import { expect, test } from "bun:test";
import {
  createSprite,
  getCel,
  pixelVersion,
  serializeSprite,
} from "@motif/core";
import {
  createSession,
  DEFAULT_SETTINGS,
  mergeSettings,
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

  client.submitStrokes("Pencil", [
    { target: TARGET, pixels: [{ x: 1, y: 0, color: 1 }] },
  ]);
  const submitted = JSON.parse(sent[0]);
  expect(client.getState().pending.map((stroke) => stroke.clientRef)).toEqual([
    submitted.clientRef,
  ]);
  expect(client.getState().pending[0].target).toEqual(TARGET);
  expect(pixels(client)).toEqual([0, 0]);
  const { sprite } = client.getState();
  const drawnOn = sprite && getCel(sprite, TARGET).pixels;
  if (!drawnOn) {
    throw new Error("The client has no document yet.");
  }
  const versionBefore = pixelVersion(drawnOn);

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
  expect(pixelVersion(drawnOn)).toBeGreaterThan(versionBefore);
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

  // A PNG sheet carries how to cut it into frames.
  client.openFile("hero.png", new Uint8Array([1, 2, 3]), {
    frameWidth: 16,
    frameHeight: 24,
  });
  expect(JSON.parse(sent[1])).toEqual({
    type: "open_file",
    name: "hero.png",
    data: "AQID",
    sheet: { frameWidth: 16, frameHeight: 24 },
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

test("settings apply at once and reach the daemon as one change", async () => {
  const sent: string[] = [];
  const socket: SocketLike = {
    onopen: null,
    onclose: null,
    onmessage: null,
    send: (data) => sent.push(data),
  };
  const client = createDocumentClient({ createSocket: () => socket });
  socket.onopen?.();

  client.updateSettings({ onion: { enabled: true } });
  client.updateSettings({ onion: { opacity: 0.5 }, editor: { wheel: "pan" } });
  expect(client.getState().settings.onion).toMatchObject({
    enabled: true,
    opacity: 0.5,
  });
  // Saved settings arriving meanwhile do not undo the change still to be sent.
  socket.onmessage?.({
    data: JSON.stringify({
      type: "settings",
      settings: mergeSettings(DEFAULT_SETTINGS, {
        editor: { showGrid: false },
      }),
    } satisfies ServerMessage),
  });
  expect(client.getState().settings.editor).toMatchObject({
    showGrid: false,
    wheel: "pan",
  });
  expect(client.getState().settings.onion.enabled).toBe(true);
  expect(sent).toEqual([]);

  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(sent.map((data) => JSON.parse(data))).toEqual([
    {
      type: "update_settings",
      patch: {
        editor: { wheel: "pan" },
        onion: { enabled: true, opacity: 0.5 },
        defaults: {},
        agents: {},
      },
    },
  ]);
});

test("a setup logs its steps, then how it ended, and starts over the next time", () => {
  const socket: SocketLike = {
    onopen: null,
    onclose: null,
    onmessage: null,
    send: () => {},
  };
  const deliver = (message: ServerMessage) =>
    socket.onmessage?.({ data: JSON.stringify(message) });
  const client = createDocumentClient({ createSocket: () => socket });
  const status: ServerMessage = {
    type: "agent_status",
    status: {
      agents: [],
      mcpCommand: "motif mcp",
      usesMotifCommand: true,
      motifCommand: null,
      canInstallCommand: true,
    },
  };
  const kinds = () =>
    client.getState().installLog?.steps.map((step) => step.kind);
  socket.onopen?.();

  client.connectAgent("claude");
  expect(client.getState().installing).toBe("claude");
  deliver({ type: "install_step", step: { kind: "note", text: "Looking" } });
  deliver({
    type: "agent_connected",
    agent: "claude",
    changed: [],
    unchanged: [],
    next: "Start Claude Code.",
  });
  expect(kinds()).toEqual(["note", "done"]);
  // Until the new status is here, the row would still say it is not connected.
  expect(client.getState().installing).toBe("claude");
  deliver(status);
  expect(client.getState().installing).toBeNull();

  client.connectAgent("codex");
  expect(kinds()).toEqual([]);
  deliver({ type: "rejected", code: "internal", message: "Cancelled." });
  expect(kinds()).toEqual(["error"]);
  deliver(status);
  expect(client.getState().installing).toBeNull();
});

test("an export reports how it went, and a late answer to an earlier one is ignored", () => {
  const sent: { type: string; clientRef?: string }[] = [];
  const socket: SocketLike = {
    onopen: null,
    onclose: null,
    onmessage: null,
    send: (data) => sent.push(JSON.parse(data)),
  };
  const deliver = (message: ServerMessage) =>
    socket.onmessage?.({ data: JSON.stringify(message) });
  const client = createDocumentClient({ createSocket: () => socket });
  const target = { format: "png", path: "a.png" } as const;
  const start = (): string => {
    client.exportSprite(target, { remember: false, replace: false });
    return sent.at(-1)?.clientRef ?? "";
  };
  const run = () => client.getState().exportRun;

  client.exportSprite(target, { remember: false, replace: false });
  expect(run()?.status).toBe("failed");
  socket.onopen?.();

  const first = start();
  client.dismissExport();
  const second = start();
  deliver({ type: "export_exists", clientRef: first, paths: ["a.png"] });
  expect(run()).toEqual({ status: "running", clientRef: second });
  deliver({ type: "export_written", clientRef: second, paths: ["a.png"] });
  expect(run()).toEqual({ status: "written", paths: ["a.png"] });

  const third = start();
  deliver({
    type: "rejected",
    clientRef: third,
    code: "invalid_argument",
    message: "No.",
  });
  expect(run()).toEqual({ status: "failed", message: "No." });
  expect(client.getState().lastError).toBeNull();
});

test("a stroke on several cels is one edit, pending on each until it is confirmed", () => {
  const sent: string[] = [];
  const socket: SocketLike = {
    onopen: null,
    onclose: null,
    onmessage: null,
    send: (data) => sent.push(data),
  };
  const client = createDocumentClient({ createSocket: () => socket });
  socket.onopen?.();
  const second = { layer: "L1", frame: "F2" };
  const pixels = [{ x: 0, y: 0, color: 1 }];
  client.submitStrokes("Pencil", [
    { target: TARGET, pixels },
    { target: second, pixels },
    { target: { layer: "L1", frame: "F3" }, pixels: [] },
  ]);
  expect(sent).toHaveLength(1);
  const { clientRef, label, ops } = JSON.parse(sent[0]);
  expect(label).toBe("Pencil on 2 cels");
  expect(ops).toHaveLength(2);
  expect(client.getState().pending.map(({ target }) => target)).toEqual([
    TARGET,
    second,
  ]);
  socket.onmessage?.({ data: JSON.stringify({ type: "ignored", clientRef }) });
  expect(client.getState().pending).toEqual([]);

  // Too much for one message is refused with a reason, not sent to be cut off.
  const huge = new Array(2_000_001).fill(pixels[0]);
  client.submitStrokes("Fill", [{ target: TARGET, pixels: huge }]);
  expect(sent).toHaveLength(1);
  expect(client.getState().lastError).toContain("Select fewer frames");
});

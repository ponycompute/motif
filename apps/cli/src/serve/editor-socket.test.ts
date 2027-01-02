import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { encodePng, importFile } from "@motif/codecs";
import { bytesToBase64, createSprite, type Sprite } from "@motif/core";
import {
  type ChatController,
  type ChatEvent,
  createWorkspace,
  DEFAULT_SETTINGS,
  EMPTY_CHAT,
  mergeSettings,
  type ServerMessage,
  type Settings,
} from "@motif/session";
import { createEditorSockets, type EditorContext } from "./editor-socket";

function testContext(overrides: Partial<EditorContext> = {}): EditorContext {
  let settings: Settings = DEFAULT_SETTINGS;
  return {
    version: "9.9.9",
    projectDirectory: "/games/knight",
    settings: {
      load: async () => settings,
      update: async (patch) => {
        settings = mergeSettings(settings, patch);
        return settings;
      },
    },
    agentStatus: async () => ({
      agents: [],
      mcpCommand: "motif mcp",
      usesMotifCommand: true,
      motifCommand: null,
      canInstallCommand: false,
    }),
    connectAgent: async () => ({
      changed: ["/games/knight/.mcp.json"],
      unchanged: [],
      next: "Start Claude Code.",
    }),
    runExports: async () => ["png → hero.png: /games/knight/hero.png"],
    exportSprite: async (_sprite, target) => ({
      status: "written",
      paths: [target.path],
    }),
    revealProject: () => {},
    importFile,
    ...overrides,
  };
}

/** A project with one tab, as a fresh daemon has. */
function singleWorkspace({ sprite }: { sprite: Sprite }) {
  return createWorkspace({
    documents: [{ id: "D1", sprite }],
    blank: () => sprite,
  });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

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
    socket,
    received,
    message: (value: object) =>
      handlers.get("message")?.(Buffer.from(JSON.stringify(value))),
  };
}

test("an editor can open a Pixelorama file, and every editor gets the new document", async () => {
  const workspace = singleWorkspace({
    sprite: createSprite({
      id: "s",
      name: "old",
      width: 4,
      height: 4,
      palette: [],
    }),
  });
  const sockets = createEditorSockets(workspace, testContext());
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

  expect(workspace.session.getSprite().name).toBe("animated_layer_effect");
  const [snapshot, opened] = opener.received
    .filter((message) => message.type !== "tabs")
    .slice(-2);
  expect(snapshot.type).toBe("snapshot");
  expect(opened).toMatchObject({
    type: "opened",
    name: "animated_layer_effect.pxo",
  });
  expect(
    watcher.received.filter((message) => message.type === "snapshot"),
  ).toHaveLength(2);
});

test("an editor can open a PNG as one image or cut into frames, and a bad cut changes nothing", () => {
  const workspace = singleWorkspace({
    sprite: createSprite({
      id: "s",
      name: "old",
      width: 4,
      height: 4,
      palette: [],
    }),
  });
  const sockets = createEditorSockets(workspace, testContext());
  const editor = fakeSocket();
  sockets.add(editor.socket);
  // Two 2x2 frames side by side: red, then blue.
  const rgba = new Uint8Array(4 * 2 * 4);
  for (let pixel = 0; pixel < 8; pixel++) {
    rgba.set(pixel % 4 < 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], pixel * 4);
  }
  const data = bytesToBase64(encodePng(rgba, 4, 2));

  editor.message({ type: "open_file", name: "hero.png", data });
  expect(workspace.session.getSprite()).toMatchObject({
    name: "hero",
    width: 4,
  });
  expect(workspace.session.getSprite().frames).toHaveLength(1);

  editor.message({
    type: "open_file",
    name: "hero.png",
    data,
    sheet: { frameWidth: 2, frameHeight: 2 },
  });
  expect(workspace.session.getSprite()).toMatchObject({ width: 2, height: 2 });
  expect(workspace.session.getSprite().frames).toHaveLength(2);
  expect(editor.received.at(-1)).toEqual({
    type: "opened",
    name: "hero.png",
    warnings: [],
  });

  editor.message({
    type: "open_file",
    name: "hero.png",
    data,
    sheet: {
      frameData: JSON.stringify({
        frames: [{ frame: { x: 0, y: 0, w: 4, h: 2 }, duration: 250 }],
      }),
    },
  });
  expect(workspace.session.getSprite().frames).toEqual([
    { id: "F1", durationMs: 250 },
  ]);

  editor.message({
    type: "open_file",
    name: "hero.png",
    data,
    sheet: { frameWidth: 3, frameHeight: 3 },
  });
  expect(editor.received.at(-1)).toMatchObject({
    type: "rejected",
    message: "Frames of 3x3 do not fit in this 4x2 image.",
  });
  expect(workspace.session.getSprite().frames).toEqual([
    { id: "F1", durationMs: 250 },
  ]);
});

test("a file Motif cannot read is rejected and the document stays", () => {
  const workspace = singleWorkspace({
    sprite: createSprite({
      id: "s",
      name: "old",
      width: 4,
      height: 4,
      palette: [],
    }),
  });
  const sockets = createEditorSockets(workspace, testContext());
  const editor = fakeSocket();
  sockets.add(editor.socket);
  editor.message({ type: "open_file", name: "hero.aseprite", data: "AQID" });
  expect(workspace.session.getSprite().name).toBe("old");
  expect(
    editor.received.filter((message) => message.type === "rejected"),
  ).toHaveLength(1);
});

test("an editor can start a new sprite, keeping the palette or not", () => {
  const workspace = singleWorkspace({
    sprite: createSprite({
      id: "s",
      name: "old",
      width: 4,
      height: 4,
      palette: ["#123456"],
    }),
  });
  const sockets = createEditorSockets(workspace, testContext());
  const editor = fakeSocket();
  sockets.add(editor.socket);

  editor.message({
    type: "new_sprite",
    name: "Hero",
    width: 48,
    height: 24,
    keepPalette: true,
  });
  const kept = workspace.session.getSprite();
  expect([kept.name, kept.width, kept.height]).toEqual(["Hero", 48, 24]);
  expect(kept.palette.colors.slice(1)).toEqual(["#123456"]);
  expect(
    editor.received.filter((message) => message.type !== "tabs").at(-1)?.type,
  ).toBe("snapshot");

  editor.message({
    type: "new_sprite",
    width: 8,
    height: 8,
    keepPalette: false,
  });
  expect(workspace.session.getSprite().palette.colors.length).toBeGreaterThan(
    10,
  );

  editor.message({
    type: "new_sprite",
    width: 0,
    height: 8,
    keepPalette: false,
  });
  expect(
    editor.received.filter((message) => message.type === "rejected"),
  ).toHaveLength(1);
  expect(workspace.session.getSprite().width).toBe(8);
});

function blankWorkspace() {
  return singleWorkspace({
    sprite: createSprite({
      id: "s",
      name: "old",
      width: 4,
      height: 4,
      palette: ["#ff0000"],
    }),
  });
}

test("a new editor gets the document, who it is talking to, and the settings", async () => {
  const sockets = createEditorSockets(blankWorkspace(), testContext());
  const editor = fakeSocket();
  sockets.add(editor.socket);
  await settle();
  expect(editor.received.map((message) => message.type)).toEqual([
    "tabs",
    "snapshot",
    "hello",
    "settings",
  ]);
  expect(editor.received[2]).toEqual({
    type: "hello",
    version: "9.9.9",
    projectDirectory: "/games/knight",
    chat: false,
  });
});

test("a settings change reaches every editor", async () => {
  const sockets = createEditorSockets(blankWorkspace(), testContext());
  const changer = fakeSocket();
  const other = fakeSocket();
  sockets.add(changer.socket);
  sockets.add(other.socket);
  changer.message({
    type: "update_settings",
    patch: { onion: { enabled: true, before: 2 } },
  });
  await settle();
  for (const editor of [changer, other]) {
    const last = editor.received.at(-1);
    expect(last?.type).toBe("settings");
    expect(last?.type === "settings" && last.settings.onion).toMatchObject({
      enabled: true,
      before: 2,
    });
  }
  changer.message({
    type: "update_settings",
    patch: { defaults: { width: 0 } },
  });
  await settle();
  expect(changer.received.at(-1)).toMatchObject({ type: "rejected" });
});

test("connecting an agent reports what was written, then the new status", async () => {
  const connected: string[] = [];
  const sockets = createEditorSockets(
    blankWorkspace(),
    testContext({
      connectAgent: async (agent) => {
        connected.push(agent);
        return { changed: ["/x/.mcp.json"], unchanged: [], next: "Go." };
      },
    }),
  );
  const editor = fakeSocket();
  sockets.add(editor.socket);
  editor.message({ type: "connect_agent", agent: "claude" });
  await settle();
  expect(connected).toEqual(["claude"]);
  expect(editor.received.slice(-2).map((message) => message.type)).toEqual([
    "agent_connected",
    "agent_status",
  ]);
  editor.message({ type: "connect_agent", agent: "notepad" });
  await settle();
  expect(
    editor.received.filter((message) => message.type === "rejected"),
  ).toHaveLength(1);
});

test("installing the motif command answers with the new status, or why it failed", async () => {
  let cancelled = false;
  const sockets = createEditorSockets(
    blankWorkspace(),
    testContext({
      installCommand: async () => {
        if (cancelled) {
          throw new Error("The motif command was not installed.");
        }
      },
    }),
  );
  const editor = fakeSocket();
  sockets.add(editor.socket);
  editor.message({ type: "install_command" });
  await settle();
  expect(editor.received.at(-1)?.type).toBe("agent_status");
  cancelled = true;
  editor.message({ type: "install_command" });
  await settle();
  expect(editor.received.at(-1)).toMatchObject({
    type: "rejected",
    message: "The motif command was not installed.",
  });
});

test("exports run from the editor, and a failure comes back as a rejection", async () => {
  let fail = false;
  const sockets = createEditorSockets(
    blankWorkspace(),
    testContext({
      runExports: async () => {
        if (fail) {
          throw new Error("This document remembers no exports.");
        }
        return ["written"];
      },
    }),
  );
  const editor = fakeSocket();
  sockets.add(editor.socket);
  editor.message({ type: "run_exports" });
  await settle();
  expect(editor.received.at(-1)).toEqual({
    type: "exported",
    lines: ["written"],
  });
  fail = true;
  editor.message({ type: "run_exports" });
  await settle();
  expect(editor.received.at(-1)).toMatchObject({
    type: "rejected",
    message: "This document remembers no exports.",
  });
});

test("the editor can rename the document and start one with its own frame length", () => {
  const workspace = blankWorkspace();
  const sockets = createEditorSockets(workspace, testContext());
  const editor = fakeSocket();
  sockets.add(editor.socket);
  editor.message({
    type: "submit",
    clientRef: "c1",
    label: "Rename",
    ops: [{ type: "set_sprite_name", name: "Knight" }],
  });
  expect(workspace.session.getSprite().name).toBe("Knight");
  editor.message({
    type: "new_sprite",
    width: 8,
    height: 8,
    keepPalette: true,
    frameMs: 150,
  });
  expect(workspace.session.getSprite().frames[0].durationMs).toBe(150);
});

function fakeChat() {
  const calls: string[] = [];
  let listener: (event: ChatEvent) => void = () => {};
  const chat: ChatController = {
    state: () => ({ ...EMPTY_CHAT, agent: "codex", status: "ready" }),
    subscribe: (next) => {
      listener = next;
      return () => {};
    },
    start: async (agent) => void calls.push(`start ${agent}`),
    stop: async () => void calls.push("stop"),
    send: async (text) => void calls.push(`send ${text}`),
    cancel: () => void calls.push("cancel"),
    answer: (id, option) => void calls.push(`answer ${id} ${option}`),
  };
  return { chat, calls, emit: (event: ChatEvent) => listener(event) };
}

test("an editor gets the chat as it is, then every change to it", async () => {
  const fake = fakeChat();
  const sockets = createEditorSockets(
    blankWorkspace(),
    testContext({ chat: fake.chat }),
  );
  const editor = fakeSocket();
  sockets.add(editor.socket);
  await settle();
  expect(editor.received[2]).toMatchObject({ type: "hello", chat: true });
  expect(editor.received[3]).toEqual({
    type: "chat",
    event: {
      type: "reset",
      state: { ...EMPTY_CHAT, agent: "codex", status: "ready" },
    },
  });
  fake.emit({ type: "status", status: "working", error: null });
  expect(editor.received.at(-1)).toEqual({
    type: "chat",
    event: { type: "status", status: "working", error: null },
  });
});

test("chat messages reach the chat", async () => {
  const fake = fakeChat();
  const sockets = createEditorSockets(
    blankWorkspace(),
    testContext({ chat: fake.chat }),
  );
  const editor = fakeSocket();
  sockets.add(editor.socket);
  editor.message({ type: "chat_start", agent: "antigravity" });
  editor.message({ type: "chat_send", text: "draw a knight" });
  editor.message({ type: "chat_answer", permissionId: "p1", optionId: "yes" });
  editor.message({ type: "chat_cancel" });
  editor.message({ type: "chat_stop" });
  editor.message({ type: "chat_send", text: "   " });
  await settle();
  expect(fake.calls).toEqual([
    "start antigravity",
    "send draw a knight",
    "answer p1 yes",
    "cancel",
    "stop",
  ]);
  expect(
    editor.received.filter((message) => message.type === "rejected"),
  ).toHaveLength(1);
});

test("a daemon without a chat refuses chat messages", async () => {
  const sockets = createEditorSockets(blankWorkspace(), testContext());
  const editor = fakeSocket();
  sockets.add(editor.socket);
  editor.message({ type: "chat_start", agent: "claude" });
  await settle();
  expect(
    editor.received.find((message) => message.type === "rejected"),
  ).toMatchObject({ message: "This Motif cannot run an agent chat." });
});

test("an export from the editor is written, and remembered only when it was", async () => {
  const workspace = blankWorkspace();
  const sockets = createEditorSockets(
    workspace,
    testContext({
      exportSprite: async (_sprite, target, replace) => ({
        status: replace ? "written" : "exists",
        paths: [target.path],
      }),
    }),
  );
  const editor = fakeSocket();
  sockets.add(editor.socket);
  const target = { format: "png", path: "art/hero.png" };
  const ask = async (clientRef: string, replace: boolean) => {
    editor.message({
      type: "export",
      clientRef,
      target,
      remember: true,
      replace,
    });
    await settle();
  };

  await ask("c1", false);
  expect(editor.received.at(-1)).toEqual({
    type: "export_exists",
    clientRef: "c1",
    paths: ["art/hero.png"],
  });
  expect(workspace.session.getSprite().exportTargets).toEqual([]);

  await ask("c2", true);
  expect(editor.received.at(-1)).toEqual({
    type: "export_written",
    clientRef: "c2",
    paths: ["art/hero.png"],
  });
  expect(workspace.session.getSprite().exportTargets).toEqual([
    { format: "png", path: "art/hero.png" },
  ]);
});

test("an export is remembered by the document it came from, not the one now in front", async () => {
  const workspace = blankWorkspace();
  const first = workspace.activeId();
  const sockets = createEditorSockets(
    workspace,
    testContext({
      exportSprite: async (sprite, target) => {
        workspace.open({ ...sprite, id: "other", exportTargets: [] });
        return { status: "written", paths: [target.path] };
      },
    }),
  );
  const editor = fakeSocket();
  sockets.add(editor.socket);
  editor.message({
    type: "export",
    clientRef: "c1",
    target: { format: "gif", path: "a.gif" },
    remember: true,
    replace: false,
  });
  await settle();
  expect(workspace.session.getSprite().exportTargets).toEqual([]);
  expect(workspace.get(first)?.getSprite().exportTargets).toHaveLength(1);
});

test("a failed export comes back with the reference it was asked with", async () => {
  const sockets = createEditorSockets(
    blankWorkspace(),
    testContext({
      exportSprite: async () => {
        throw new Error("The disk is full.");
      },
    }),
  );
  const editor = fakeSocket();
  sockets.add(editor.socket);
  editor.message({
    type: "export",
    clientRef: "c1",
    target: { format: "png", path: "a.png" },
    remember: true,
    replace: false,
  });
  await settle();
  expect(editor.received.at(-1)).toMatchObject({
    type: "rejected",
    clientRef: "c1",
    message: "The disk is full.",
  });
});

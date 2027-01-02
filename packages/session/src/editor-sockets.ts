import {
  type Actor,
  base64ToBytes,
  createSprite,
  DEFAULT_PALETTE,
  type ExportTarget,
  MotifError,
  type Sprite,
  serializeSprite,
} from "@motif/core";
import type { ChatController } from "./chat";
import { decodeSelection } from "./mask-runs";
import {
  type AgentName,
  type AgentStatusReport,
  type ClientMessage,
  clientMessageSchema,
  type GridRestoreChoice,
  type InstallStep,
  type ServerMessage,
  type SheetSlicing,
  summarizeTransaction,
  toWirePatches,
} from "./protocol";
import type { Settings, SettingsPatch } from "./settings";
import type { Workspace } from "./workspace";

const HUMAN: Actor = { kind: "human", id: "human", name: "You" };

/**
 * One editor's connection, as the daemon sees it: a WebSocket in the daemon, or an
 * in-memory pair when the editor runs in a page with no daemon at all.
 */
export interface EditorSocket {
  send(data: string): void;
  on(
    event: "message" | "close" | "error",
    handler: (data?: unknown) => void,
  ): unknown;
  close(): void;
}

export interface SettingsStore {
  load(): Promise<Settings>;
  update(patch: SettingsPatch): Promise<Settings>;
}

/** What connecting an agent wrote, as `motif install` reports it. */
export interface InstallOutcome {
  changed: string[];
  unchanged: string[];
  next: string;
}

/** The files an export wrote, relative to the project, or those it would have replaced. */
export interface ExportOutcome {
  status: "written" | "exists";
  paths: string[];
}

/** What the editor's settings screen reaches through the daemon, beyond the document. */
export interface EditorContext {
  version: string;
  projectDirectory: string;
  settings: SettingsStore;
  agentStatus(): Promise<AgentStatusReport>;
  connectAgent(
    agent: AgentName,
    onStep: (step: InstallStep) => void,
  ): Promise<InstallOutcome>;
  /** Puts the `motif` command on the user's PATH; left out where this daemon cannot. */
  installCommand?(onStep: (step: InstallStep) => void): Promise<unknown>;
  /** Writes the remembered exports of the current document; one line per export. */
  runExports(): Promise<string[]>;
  /**
   * Writes one export of the sprite into the project. Files already there stay as they are,
   * and are reported, unless `replace` is set.
   */
  exportSprite(
    sprite: Sprite,
    target: ExportTarget,
    replace: boolean,
  ): Promise<ExportOutcome>;
  revealProject(): void;
  /** Reads an .aseprite, .ase, .pxo or .png file the user opened; `sheet` cuts a PNG into frames. */
  importFile(
    name: string,
    bytes: Uint8Array,
    sheet?: SheetSlicing,
    restore?: GridRestoreChoice,
  ): { sprite: Sprite; warnings: string[] };
  /** The agent chat, where this daemon can run agents. */
  chat?: ChatController;
}

export interface EditorSockets {
  add(socket: EditorSocket): void;
  closeAll(): void;
}

/**
 * Keeps every open editor in step with the workspace: the tabs and a snapshot of the one in
 * front on connect, then each committed transaction, whoever made it.
 */
export function createEditorSockets(
  workspace: Workspace,
  context: EditorContext,
): EditorSockets {
  const { session } = workspace;
  const sockets = new Set<EditorSocket>();
  // Set while a socket's own submission is being applied, so its echo can carry clientRef.
  let submitting: { socket: EditorSocket; clientRef: string } | null = null;

  const send = (socket: EditorSocket, message: ServerMessage): void => {
    socket.send(JSON.stringify(message));
  };
  const snapshot = (): ServerMessage => ({
    type: "snapshot",
    sprite: serializeSprite(session.getSprite()),
    history: session
      .getHistory()
      .map((transaction) =>
        summarizeTransaction(transaction, session.isReverted(transaction.id)),
      ),
    seq: session.getSeq(),
  });

  session.subscribe((event) => {
    for (const socket of sockets) {
      if (event.type === "reset") {
        send(socket, snapshot());
        continue;
      }
      send(socket, {
        type: "committed",
        transaction: summarizeTransaction(event.transaction, false),
        patches: toWirePatches(event.transaction.patches),
        clientRef:
          submitting?.socket === socket ? submitting.clientRef : undefined,
      });
    }
  });

  const broadcast = (message: ServerMessage): void => {
    for (const socket of sockets) {
      send(socket, message);
    }
  };
  const tabs = (): ServerMessage => ({
    type: "tabs",
    documents: workspace.list(),
    active: workspace.activeId(),
  });
  workspace.subscribe((event) => {
    if (event.type === "tabs") {
      broadcast(tabs());
    }
  });
  context.chat?.subscribe((event) => broadcast({ type: "chat", event }));
  const chat = (): ChatController => {
    if (!context.chat) {
      throw new Error("This Motif cannot run an agent chat.");
    }
    return context.chat;
  };
  const reject = (
    socket: EditorSocket,
    error: unknown,
    clientRef?: string,
  ): void =>
    send(socket, {
      type: "rejected",
      clientRef,
      code: error instanceof MotifError ? error.code : "invalid_message",
      message: error instanceof Error ? error.message : String(error),
    });
  /** For requests that touch the disk: the reply comes later, or a rejection does. */
  const later = (
    socket: EditorSocket,
    work: Promise<void>,
    clientRef?: string,
  ): void => {
    work.catch((error: unknown) => reject(socket, error, clientRef));
  };

  const exportTarget = async (
    socket: EditorSocket,
    request: Extract<ClientMessage, { type: "export" }>,
  ): Promise<void> => {
    const { clientRef, target } = request;
    // Another tab may come to the front while the files are written.
    const document = workspace.get(workspace.activeId()) ?? session;
    const { status, paths } = await context.exportSprite(
      document.getSprite(),
      target,
      request.replace,
    );
    if (status === "written" && request.remember) {
      document.submit(HUMAN, {
        label: `Remember export ${target.path}`,
        ops: [{ type: "set_export_target", target }],
      });
    }
    send(socket, { type: `export_${status}`, clientRef, paths });
  };

  const sendSteps =
    (socket: EditorSocket) =>
    (step: InstallStep): void =>
      send(socket, { type: "install_step", step });

  const handle = (socket: EditorSocket, raw: string): void => {
    let clientRef: string | undefined;
    try {
      const message = clientMessageSchema.parse(JSON.parse(raw));
      switch (message.type) {
        case "submit": {
          clientRef = message.clientRef;
          submitting = { socket, clientRef };
          const transaction = session.submit(HUMAN, {
            label: message.label,
            ops: message.ops,
          });
          if (!transaction) {
            send(socket, { type: "ignored", clientRef });
          }
          return;
        }
        case "undo":
          session.undo(HUMAN);
          return;
        case "redo":
          session.redo(HUMAN);
          return;
        case "revert":
          session.revert(HUMAN, message.transactionId, {
            wholeTask: message.wholeTask,
          });
          return;
        case "open_file": {
          const { sprite, warnings } = context.importFile(
            message.name,
            base64ToBytes(message.data),
            message.sheet,
            message.restore,
          );
          workspace.open(sprite);
          send(socket, { type: "opened", name: message.name, warnings });
          return;
        }
        case "new_sprite": {
          const current = session.getSprite();
          const sprite = createSprite({
            id: crypto.randomUUID(),
            name: message.name ?? "Untitled",
            width: message.width,
            height: message.height,
            palette: message.keepPalette
              ? current.palette.colors.slice(1)
              : [...DEFAULT_PALETTE],
            colorMode: message.colorMode,
          });
          if (message.frameMs !== undefined) {
            sprite.frames[0].durationMs = message.frameMs;
          }
          workspace.open(sprite);
          return;
        }
        case "switch_document":
          workspace.switchTo(message.id);
          return;
        case "close_document":
          workspace.close(message.id);
          return;
        case "update_settings":
          later(
            socket,
            context.settings
              .update(message.patch)
              .then((settings) => broadcast({ type: "settings", settings })),
          );
          return;
        case "agent_status":
          later(
            socket,
            context
              .agentStatus()
              .then((status) => send(socket, { type: "agent_status", status })),
          );
          return;
        case "connect_agent":
          later(
            socket,
            context
              .connectAgent(message.agent, sendSteps(socket))
              .then(async (result) => {
                send(socket, {
                  type: "agent_connected",
                  agent: message.agent,
                  ...result,
                });
                send(socket, {
                  type: "agent_status",
                  status: await context.agentStatus(),
                });
              }),
          );
          return;
        case "install_command":
          later(
            socket,
            Promise.resolve(context.installCommand?.(sendSteps(socket))).then(
              async () =>
                send(socket, {
                  type: "agent_status",
                  status: await context.agentStatus(),
                }),
            ),
          );
          return;
        case "run_exports":
          later(
            socket,
            context
              .runExports()
              .then((lines) => send(socket, { type: "exported", lines })),
          );
          return;
        case "export":
          clientRef = message.clientRef;
          later(socket, exportTarget(socket, message), clientRef);
          return;
        case "reveal_project":
          context.revealProject();
          return;
        case "chat_start":
          later(socket, chat().start(message.agent));
          return;
        case "chat_stop":
          later(socket, chat().stop());
          return;
        case "chat_send":
          later(socket, chat().send(message.text));
          return;
        case "chat_cancel":
          chat().cancel();
          return;
        case "chat_answer":
          chat().answer(message.permissionId, message.optionId);
          return;
        case "presence":
          session.setPresence({
            layer: message.layer,
            frame: message.frame,
            color: message.color,
            selection:
              message.selection &&
              decodeSelection(message.selection, message.selectionMask),
          });
          return;
      }
    } catch (error) {
      reject(socket, error, clientRef);
    } finally {
      submitting = null;
    }
  };

  return {
    add(socket) {
      sockets.add(socket);
      send(socket, tabs());
      send(socket, snapshot());
      send(socket, {
        type: "hello",
        version: context.version,
        projectDirectory: context.projectDirectory,
        chat: context.chat !== undefined,
      });
      if (context.chat) {
        send(socket, {
          type: "chat",
          event: { type: "reset", state: context.chat.state() },
        });
      }
      void context.settings
        .load()
        .then((settings) => send(socket, { type: "settings", settings }));
      socket.on("message", (data) => handle(socket, String(data)));
      const remove = (): void => {
        sockets.delete(socket);
        if (sockets.size === 0) {
          // Nobody is looking any more, so there is no selection for an agent to act on.
          session.setPresence(null);
        }
      };
      socket.on("close", remove);
      socket.on("error", remove);
    },
    closeAll() {
      for (const socket of sockets) {
        socket.close();
      }
    },
  };
}

import type { Actor } from "@motif/core";
import {
  base64ToBytes,
  createSprite,
  DEFAULT_PALETTE,
  MotifError,
  serializeSprite,
} from "@motif/core";
import { importFile } from "@motif/mcp";
import {
  type AgentName,
  type AgentStatusReport,
  clientMessageSchema,
  type ServerMessage,
  type Session,
  summarizeTransaction,
  toWirePatches,
} from "@motif/session";
import type { WebSocket } from "ws";
import type { InstallResult } from "../install/install-agent";
import type { SettingsStore } from "../settings/settings-store";

const HUMAN: Actor = { kind: "human", id: "human", name: "You" };

/** What the editor's settings screen reaches through the daemon, beyond the document. */
export interface EditorContext {
  version: string;
  projectDirectory: string;
  settings: SettingsStore;
  agentStatus(): Promise<AgentStatusReport>;
  connectAgent(agent: AgentName): Promise<InstallResult>;
  /** Writes the remembered exports of the current document; one line per export. */
  runExports(): Promise<string[]>;
  revealProject(): void;
}

export interface EditorSockets {
  add(socket: WebSocket): void;
  closeAll(): void;
}

/**
 * Keeps every open editor in step with the session: a snapshot on connect, then each
 * committed transaction, whoever made it.
 */
export function createEditorSockets(
  session: Session,
  context: EditorContext,
): EditorSockets {
  const sockets = new Set<WebSocket>();
  // Set while a socket's own submission is being applied, so its echo can carry clientRef.
  let submitting: { socket: WebSocket; clientRef: string } | null = null;

  const send = (socket: WebSocket, message: ServerMessage): void => {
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
  const reject = (
    socket: WebSocket,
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
  const later = (socket: WebSocket, work: Promise<void>): void => {
    work.catch((error: unknown) => reject(socket, error));
  };

  const handle = (socket: WebSocket, raw: string): void => {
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
          session.revert(HUMAN, message.transactionId);
          return;
        case "open_file": {
          const { sprite, warnings } = importFile(
            message.name,
            base64ToBytes(message.data),
          );
          session.reset(sprite);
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
          });
          if (message.frameMs !== undefined) {
            sprite.frames[0].durationMs = message.frameMs;
          }
          session.reset(sprite);
          return;
        }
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
            context.connectAgent(message.agent).then(async (result) => {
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
        case "run_exports":
          later(
            socket,
            context
              .runExports()
              .then((lines) => send(socket, { type: "exported", lines })),
          );
          return;
        case "reveal_project":
          context.revealProject();
          return;
        case "presence":
          session.setPresence({
            layer: message.layer,
            frame: message.frame,
            color: message.color,
            selection: message.selection,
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
      send(socket, snapshot());
      send(socket, {
        type: "hello",
        version: context.version,
        projectDirectory: context.projectDirectory,
      });
      void context.settings
        .load()
        .then((settings) => send(socket, { type: "settings", settings }));
      socket.on("message", (data) => handle(socket, data.toString()));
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

import {
  bytesToBase64,
  deserializeSprite,
  type Rect,
  type Sprite,
} from "@motif/core";
import {
  appendSummary,
  applyWirePatches,
  type ClientMessage,
  MAX_OPEN_FILE_BYTES,
  type ServerMessage,
  type TransactionSummary,
} from "@motif/session";

export type Presence = Omit<
  Extract<ClientMessage, { type: "presence" }>,
  "type"
>;

export type ClientOp = Extract<
  ClientMessage,
  { type: "submit" }
>["ops"][number];

/** A stroke the user has finished but the server has not confirmed yet. */
export interface PendingStroke {
  clientRef: string;
  pixels: { x: number; y: number; color: number }[];
}

export interface DocumentState {
  status: "connecting" | "open" | "closed";
  sprite: Sprite | null;
  /** Bumped whenever the sprite's pixels change; the sprite object itself is mutated in place. */
  revision: number;
  history: TransactionSummary[];
  pending: PendingStroke[];
  /** The latest change made by someone else, so the canvas can point it out. */
  remoteChange: { seq: number; rect: Rect; actorName: string } | null;
  lastError: string | null;
  /** The file this editor opened most recently, and what could not be carried over from it. */
  opened: { name: string; warnings: string[] } | null;
}

export type NewSpriteOptions = Omit<
  Extract<ClientMessage, { type: "new_sprite" }>,
  "type"
>;

export interface DocumentClient {
  getState(): DocumentState;
  subscribe(listener: () => void): () => void;
  submitStroke(
    label: string,
    target: { layer: string; frame: string },
    pixels: PendingStroke["pixels"],
  ): void;
  /** Sends ops that need no preview, such as adding a layer. */
  submit(label: string, ops: ClientOp[]): void;
  undo(): void;
  redo(): void;
  revert(transactionId: string): void;
  /** Tells the server what the user is looking at, so an agent can be pointed at it. */
  setPresence(presence: Presence): void;
  /** Asks the server to replace the document with an .aseprite, .ase or .pxo file. */
  openFile(name: string, bytes: Uint8Array): void;
  /** Asks the server to replace the document with an empty sprite. */
  newSprite(options: NewSpriteOptions): void;
  dismissOpened(): void;
}

/** The subset of WebSocket the client uses, so tests can supply a fake. */
export interface SocketLike {
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  send(data: string): void;
}

const RECONNECT_DELAY_MS = 1000;

/**
 * The editor's view of the shared document. The server decides the order of all edits, so
 * the sprite here only ever changes by applying what the server committed.
 */
export function createDocumentClient(dependencies: {
  createSocket: () => SocketLike;
}): DocumentClient {
  let state: DocumentState = {
    status: "connecting",
    sprite: null,
    revision: 0,
    history: [],
    pending: [],
    remoteChange: null,
    lastError: null,
    opened: null,
  };
  const listeners = new Set<() => void>();
  let socket: SocketLike | null = null;
  let nextRef = 1;
  let presence: Presence | null = null;

  const update = (changes: Partial<DocumentState>): void => {
    state = { ...state, ...changes };
    for (const listener of listeners) {
      listener();
    }
  };
  const withoutPending = (clientRef: string | undefined): PendingStroke[] =>
    clientRef
      ? state.pending.filter((stroke) => stroke.clientRef !== clientRef)
      : state.pending;

  const receive = (message: ServerMessage): void => {
    switch (message.type) {
      case "snapshot":
        update({
          sprite: deserializeSprite(message.sprite),
          revision: state.revision + 1,
          history: message.history,
          pending: [],
          remoteChange: null,
        });
        return;
      case "committed": {
        if (!state.sprite) {
          return;
        }
        applyWirePatches(state.sprite, message.patches);
        const { transaction } = message;
        const isRemote =
          transaction.actor.kind === "agent" && transaction.bounds !== null;
        update({
          revision: state.revision + 1,
          history: appendSummary(state.history, transaction),
          pending: withoutPending(message.clientRef),
          remoteChange:
            isRemote && transaction.bounds
              ? {
                  seq: transaction.seq,
                  rect: transaction.bounds,
                  actorName: transaction.actor.name,
                }
              : state.remoteChange,
        });
        return;
      }
      case "opened":
        update({
          opened: { name: message.name, warnings: message.warnings },
          lastError: null,
        });
        return;
      case "ignored":
        update({ pending: withoutPending(message.clientRef) });
        return;
      case "rejected":
        update({
          pending: withoutPending(message.clientRef),
          lastError: message.message,
        });
        return;
    }
  };

  const connect = (): void => {
    const opened = dependencies.createSocket();
    socket = opened;
    opened.onopen = () => {
      update({ status: "open", lastError: null });
      // A reconnected server has forgotten what this editor was looking at.
      if (presence) {
        opened.send(JSON.stringify({ type: "presence", ...presence }));
      }
    };
    opened.onmessage = (event) =>
      receive(JSON.parse(String(event.data)) as ServerMessage);
    opened.onclose = () => {
      socket = null;
      update({ status: "closed", pending: [] });
      setTimeout(connect, RECONNECT_DELAY_MS);
    };
  };
  connect();

  const send = (message: ClientMessage): boolean => {
    if (!socket || state.status !== "open") {
      return false;
    }
    socket.send(JSON.stringify(message));
    return true;
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    submitStroke(label, target, pixels) {
      if (pixels.length === 0) {
        return;
      }
      const clientRef = `c${nextRef++}`;
      const op: ClientOp = { type: "set_pixels", target, pixels };
      if (send({ type: "submit", clientRef, label, ops: [op] })) {
        update({ pending: [...state.pending, { clientRef, pixels }] });
      }
    },
    submit(label, ops) {
      send({ type: "submit", clientRef: `c${nextRef++}`, label, ops });
    },
    undo: () => void send({ type: "undo" }),
    redo: () => void send({ type: "redo" }),
    revert: (transactionId) => void send({ type: "revert", transactionId }),
    setPresence(next) {
      presence = next;
      send({ type: "presence", ...next });
    },
    openFile(name, bytes) {
      if (bytes.length > MAX_OPEN_FILE_BYTES) {
        update({
          lastError: `${name} is larger than ${MAX_OPEN_FILE_BYTES / 1024 / 1024} MB, which is more than Motif opens.`,
        });
        return;
      }
      if (!send({ type: "open_file", name, data: bytesToBase64(bytes) })) {
        update({
          lastError: "Not connected to Motif, so the file was not opened.",
        });
      }
    },
    newSprite(options) {
      if (!send({ type: "new_sprite", ...options })) {
        update({
          lastError: "Not connected to Motif, so no new sprite was made.",
        });
      }
    },
    dismissOpened: () => update({ opened: null }),
  };
}

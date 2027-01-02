import {
  bytesToBase64,
  deserializeSprite,
  type ExportTarget,
  type Rect,
  type Sprite,
} from "@motif/core";
import {
  type AgentName,
  type AgentStatusReport,
  appendSummary,
  applyChatEvent,
  applyWirePatches,
  type ChatAgent,
  type ChatState,
  type ClientMessage,
  DEFAULT_SETTINGS,
  type DocumentInfo,
  EMPTY_CHAT,
  type GridRestoreChoice,
  type InstallStep,
  MAX_OPEN_FILE_BYTES,
  mergeSettings,
  type ServerMessage,
  type Settings,
  type SettingsPatch,
  type SheetSlicing,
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

export interface Stroke {
  /** The cel it was drawn on, which may not be the one shown by now. */
  target: { layer: string; frame: string };
  pixels: { x: number; y: number; color: number }[];
}

/** A stroke the user has finished but the server has not confirmed yet. */
export interface PendingStroke extends Stroke {
  clientRef: string;
}

/** The history label of an edit made on this many cels at once. */
export function acrossCels(label: string, count: number): string {
  return count > 1 ? `${label} on ${count} cels` : label;
}

export interface RemoteChange {
  seq: number;
  rect: Rect;
  actorName: string;
  /** What the edit was, as the agent named it: "Idle bob 2". */
  label: string;
}

export interface DocumentState {
  status: "connecting" | "open" | "closed";
  sprite: Sprite | null;
  /** Bumped whenever the sprite's pixels change; the sprite object itself is mutated in place. */
  revision: number;
  history: TransactionSummary[];
  pending: PendingStroke[];
  /** The latest change made by an agent, so the canvas can show where it is working. */
  remoteChange: RemoteChange | null;
  lastError: string | null;
  /** The file this editor opened most recently, and what could not be carried over from it. */
  opened: { name: string; warnings: string[] } | null;
  /** The user's settings; the defaults until the daemon sends the saved ones. */
  settings: Settings;
  /** The open documents, in tab order, and the one in front: what the sprite above is. */
  tabs: { documents: DocumentInfo[]; active: string } | null;
  /** The daemon this editor talks to. */
  hello: { version: string; projectDirectory: string; chat: boolean } | null;
  /** The project's agent chat, as the daemon keeps it. */
  chat: ChatState;
  agentStatus: AgentStatusReport | null;
  /** What this editor asked the daemon to set up and has no answer to yet. */
  installing: AgentName | "command" | null;
  /** What the last setup from this editor did, line by line, while it runs and after. */
  installLog: {
    /** Tells one setup from the next. */
    run: number;
    target: AgentName | "command";
    steps: InstallStep[];
  } | null;
  /** Lines from the last export run from this editor. */
  exported: string[] | null;
  /** The last single export asked for from this editor. */
  exportRun: ExportRun | null;
}

/** How one export set up in the export dialog is going. */
export type ExportRun =
  | { status: "running"; clientRef: string }
  /** The files written, or those already there, which stopped it; relative to the project. */
  | { status: "written" | "exists"; paths: string[] }
  | { status: "failed"; message: string };

export type NewSpriteOptions = Omit<
  Extract<ClientMessage, { type: "new_sprite" }>,
  "type"
>;

export interface DocumentClient {
  getState(): DocumentState;
  subscribe(listener: () => void): () => void;
  /** Draws on one or more cels as a single edit, shown at once. */
  submitStrokes(label: string, strokes: readonly Stroke[]): void;
  /** Sends ops that need no preview, such as adding a layer. */
  submit(label: string, ops: ClientOp[]): void;
  undo(): void;
  redo(): void;
  /** Reverts one edit, or with `wholeTask` every edit of the request it was part of. */
  revert(transactionId: string, wholeTask?: boolean): void;
  /** Tells the server what the user is looking at, so an agent can be pointed at it. */
  setPresence(presence: Presence): void;
  /**
   * Asks the server to open a file in a new tab; `sheet` cuts a PNG into frames, and
   * `restore` brings a PNG of pixel art drawn larger back to one pixel per art pixel.
   */
  openFile(
    name: string,
    bytes: Uint8Array,
    sheet?: SheetSlicing,
    restore?: GridRestoreChoice,
  ): void;
  /** Applies at once here; saved for every editor shortly after, so a dragged slider sends one change. */
  updateSettings(patch: SettingsPatch): void;
  requestAgentStatus(): void;
  connectAgent(agent: AgentName): void;
  /** Puts the `motif` command on the user's PATH; for daemons that can. */
  installCommand(): void;
  runExports(): void;
  /**
   * Writes one export into the project; `exportRun` says how it goes. `remember` keeps it in
   * the document, and without `replace` files already there are left alone.
   */
  exportSprite(
    target: ExportTarget,
    options: { remember: boolean; replace: boolean },
  ): void;
  /** Forgets how the last export went. */
  dismissExport(): void;
  revealProject(): void;
  /** Starts a chat with the agent, ending any other one. */
  startChat(agent: ChatAgent): void;
  stopChat(): void;
  sendChat(text: string): void;
  /** Stops the agent's current answer. */
  cancelChat(): void;
  /** Answers the agent's request to use a tool; null declines it. */
  answerChat(permissionId: string, optionId: string | null): void;
  /** Asks the server to open an empty sprite in a new tab. */
  newSprite(options: NewSpriteOptions): void;
  /** Brings another open document to the front, for every editor and agent. */
  switchDocument(id: string): void;
  /** Closes a tab; its drawing is discarded. */
  closeDocument(id: string): void;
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

/** More than this in one message could pass the daemon's 100 MB limit, which ends the connection. */
const MAX_EDIT_PIXELS = 2_000_000;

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
    settings: DEFAULT_SETTINGS,
    tabs: null,
    hello: null,
    chat: EMPTY_CHAT,
    agentStatus: null,
    installing: null,
    installLog: null,
    exported: null,
    exportRun: null,
  };
  const listeners = new Set<() => void>();
  let socket: SocketLike | null = null;
  let nextRef = 1;
  let presence: Presence | null = null;
  let unsentSettings: SettingsPatch | null = null;
  let settingsTimer: ReturnType<typeof setTimeout> | null = null;
  const SETTINGS_DELAY_MS = 250;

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

  const isCurrentExport = (clientRef: string | undefined): boolean =>
    state.exportRun?.status === "running" &&
    state.exportRun.clientRef === clientRef;

  let installRuns = 0;
  /** The setup finished or failed, and only the new status is still to come. */
  let setupEnded = false;
  const logStep = (step: InstallStep): void => {
    if (state.installLog) {
      update({
        installLog: {
          ...state.installLog,
          steps: [...state.installLog.steps, step],
        },
      });
    }
  };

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
                  label: transaction.label,
                }
              : state.remoteChange,
        });
        return;
      }
      case "tabs":
        update({
          tabs: { documents: message.documents, active: message.active },
        });
        return;
      case "hello":
        update({
          hello: {
            version: message.version,
            projectDirectory: message.projectDirectory,
            chat: message.chat,
          },
        });
        return;
      case "chat":
        update({ chat: applyChatEvent(state.chat, message.event) });
        return;
      case "settings":
        // A change of ours still waiting to be sent stays applied on top.
        update({
          settings: unsentSettings
            ? mergeSettings(message.settings, unsentSettings)
            : message.settings,
        });
        return;
      case "agent_status":
        update({
          agentStatus: message.status,
          // An agent stays "connecting" until the status that shows how it went.
          installing:
            setupEnded || state.installing === "command"
              ? null
              : state.installing,
        });
        return;
      case "install_step":
        logStep(message.step);
        return;
      case "agent_connected":
        setupEnded = true;
        logStep({ kind: "done", text: `All set. ${message.next}` });
        update({
          lastError: null,
        });
        return;
      case "exported":
        update({ exported: message.lines, lastError: null });
        return;
      case "export_written":
      case "export_exists":
        if (isCurrentExport(message.clientRef)) {
          update({
            exportRun: {
              status: message.type === "export_written" ? "written" : "exists",
              paths: message.paths,
            },
          });
        }
        return;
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
        if (isCurrentExport(message.clientRef)) {
          // The export dialog shows it, over the status bar.
          update({ exportRun: { status: "failed", message: message.message } });
          return;
        }
        update({
          pending: withoutPending(message.clientRef),
          lastError: message.message,
        });
        if (state.installing && !message.clientRef) {
          logStep({ kind: "error", text: message.message });
          if (setupEnded) {
            // Even the status failed, so there is nothing more to wait for.
            update({ installing: null });
          } else {
            setupEnded = true;
            // It may have got part of the way, such as the command but not the config.
            send({ type: "agent_status" });
          }
        }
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
      update({
        status: "closed",
        pending: [],
        installing: null,
        exportRun:
          state.exportRun?.status === "running"
            ? {
                status: "failed",
                message:
                  "The connection to Motif was lost, so the export may not have finished.",
              }
            : state.exportRun,
      });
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
  const sendEdit = (
    clientRef: string,
    label: string,
    ops: ClientOp[],
  ): boolean => {
    const pixels = ops.reduce(
      (sum, op) => sum + (op.type === "set_pixels" ? op.pixels.length : 0),
      0,
    );
    if (pixels > MAX_EDIT_PIXELS) {
      update({
        lastError: `${label} would change ${pixels.toLocaleString("en")} pixels at once, which is too many. Select fewer frames.`,
      });
      return false;
    }
    return send({ type: "submit", clientRef, label, ops });
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    submitStrokes(label, strokes) {
      const drawn = strokes.filter(({ pixels }) => pixels.length > 0);
      if (drawn.length === 0) {
        return;
      }
      const clientRef = `c${nextRef++}`;
      const ops = drawn.map(
        ({ target, pixels }): ClientOp => ({
          type: "set_pixels",
          target,
          pixels,
        }),
      );
      if (sendEdit(clientRef, acrossCels(label, drawn.length), ops)) {
        update({
          pending: [
            ...state.pending,
            ...drawn.map((stroke) => ({ clientRef, ...stroke })),
          ],
        });
      }
    },
    submit(label, ops) {
      sendEdit(`c${nextRef++}`, label, ops);
    },
    undo: () => void send({ type: "undo" }),
    redo: () => void send({ type: "redo" }),
    revert: (transactionId, wholeTask) =>
      void send({ type: "revert", transactionId, wholeTask }),
    setPresence(next) {
      presence = next;
      send({ type: "presence", ...next });
    },
    openFile(name, bytes, sheet, restore) {
      if (bytes.length > MAX_OPEN_FILE_BYTES) {
        update({
          lastError: `${name} is larger than ${MAX_OPEN_FILE_BYTES / 1024 / 1024} MB, which is more than Motif opens.`,
        });
        return;
      }
      if (
        !send({
          type: "open_file",
          name,
          data: bytesToBase64(bytes),
          sheet,
          restore,
        })
      ) {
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
    updateSettings(patch) {
      unsentSettings = {
        editor: { ...unsentSettings?.editor, ...patch.editor },
        onion: { ...unsentSettings?.onion, ...patch.onion },
        defaults: { ...unsentSettings?.defaults, ...patch.defaults },
        agents: { ...unsentSettings?.agents, ...patch.agents },
      };
      update({ settings: mergeSettings(state.settings, patch) });
      if (settingsTimer) {
        clearTimeout(settingsTimer);
      }
      settingsTimer = setTimeout(() => {
        settingsTimer = null;
        const unsent = unsentSettings;
        unsentSettings = null;
        if (unsent) {
          send({ type: "update_settings", patch: unsent });
        }
      }, SETTINGS_DELAY_MS);
    },
    requestAgentStatus: () => void send({ type: "agent_status" }),
    connectAgent(agent) {
      if (send({ type: "connect_agent", agent })) {
        setupEnded = false;
        update({
          installing: agent,
          installLog: { run: ++installRuns, target: agent, steps: [] },
          lastError: null,
        });
      }
    },
    installCommand() {
      if (send({ type: "install_command" })) {
        setupEnded = false;
        update({
          installing: "command",
          installLog: { run: ++installRuns, target: "command", steps: [] },
          lastError: null,
        });
      }
    },
    runExports() {
      update({ exported: null });
      send({ type: "run_exports" });
    },
    exportSprite(target, options) {
      const clientRef = `c${nextRef++}`;
      update({
        exportRun: send({ type: "export", clientRef, target, ...options })
          ? { status: "running", clientRef }
          : {
              status: "failed",
              message: "Not connected to Motif, so nothing was exported.",
            },
      });
    },
    dismissExport: () => update({ exportRun: null }),
    revealProject: () => void send({ type: "reveal_project" }),
    switchDocument: (id) => void send({ type: "switch_document", id }),
    closeDocument: (id) => void send({ type: "close_document", id }),
    startChat: (agent) => void send({ type: "chat_start", agent }),
    stopChat: () => void send({ type: "chat_stop" }),
    sendChat(text) {
      if (!send({ type: "chat_send", text })) {
        update({
          lastError: "Not connected to Motif, so the message was not sent.",
        });
      }
    },
    cancelChat: () => void send({ type: "chat_cancel" }),
    answerChat: (permissionId, optionId) =>
      void send({ type: "chat_answer", permissionId, optionId }),
  };
}

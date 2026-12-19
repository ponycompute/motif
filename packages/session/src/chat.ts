/**
 * The agent chat: one conversation per project, held by the daemon and shown in every
 * editor. The daemon and the editors apply the same events with `applyChatEvent`, so the
 * transcript has one shape everywhere.
 */

/** The agents Motif can chat with over the Agent Client Protocol. */
export const CHAT_AGENTS = ["antigravity", "claude", "codex"] as const;
export type ChatAgent = (typeof CHAT_AGENTS)[number];

export const CHAT_AGENT_LABELS: Record<ChatAgent, string> = {
  antigravity: "Antigravity",
  claude: "Claude",
  codex: "Codex",
};

/** The longest message the editor sends to an agent. */
export const MAX_CHAT_MESSAGE_LENGTH = 20_000;

export type ToolStatus = "pending" | "in_progress" | "completed" | "failed";

export type ChatEntry =
  | { kind: "user"; id: string; text: string }
  /** What the agent says, its streamed pieces joined. */
  | { kind: "agent"; id: string; text: string }
  | { kind: "thought"; id: string; text: string }
  | {
      kind: "tool";
      id: string;
      title: string;
      /** The agent's category for it: read, edit, execute, … */
      toolKind: string;
      status: ToolStatus;
    }
  /** Something Motif says about the conversation, such as an error from the agent. */
  | { kind: "notice"; id: string; text: string };

export interface PermissionRequest {
  id: string;
  /** What the agent wants to do. */
  title: string;
  options: { id: string; label: string; kind: string }[];
}

export type ChatStatus =
  /** No agent running. */
  | "idle"
  | "starting"
  | "ready"
  /** Answering a message. */
  | "working"
  /** The agent needs its user to sign in before it can start. */
  | "needs_login"
  | "failed";

export interface ChatState {
  agent: ChatAgent | null;
  status: ChatStatus;
  /** Why the agent could not start or stopped, while status is needs_login or failed. */
  error: string | null;
  entries: ChatEntry[];
  /** Questions from the agent waiting for an answer, oldest first. */
  permissions: PermissionRequest[];
}

export const EMPTY_CHAT: ChatState = {
  agent: null,
  status: "idle",
  error: null,
  entries: [],
  permissions: [],
};

export type ChatEvent =
  /** The whole state: when an editor connects, and when a new agent starts. */
  | { type: "reset"; state: ChatState }
  | { type: "status"; status: ChatStatus; error: string | null }
  /** Adds an entry, or replaces the one with the same id. */
  | { type: "entry"; entry: ChatEntry }
  /** Appends streamed text to an agent or thought entry, starting it if it is new. */
  | { type: "append"; id: string; kind: "agent" | "thought"; text: string }
  | { type: "permission"; request: PermissionRequest }
  | { type: "permission_done"; id: string };

export function applyChatEvent(state: ChatState, event: ChatEvent): ChatState {
  switch (event.type) {
    case "reset":
      return event.state;
    case "status":
      return { ...state, status: event.status, error: event.error };
    case "entry": {
      const index = state.entries.findIndex(
        (entry) => entry.id === event.entry.id,
      );
      const entries =
        index === -1
          ? [...state.entries, event.entry]
          : state.entries.map((entry, at) =>
              at === index ? event.entry : entry,
            );
      return { ...state, entries };
    }
    case "append": {
      const index = state.entries.findIndex((entry) => entry.id === event.id);
      const current = state.entries[index];
      const entries =
        current && (current.kind === "agent" || current.kind === "thought")
          ? state.entries.map((entry, at) =>
              at === index
                ? { ...current, text: current.text + event.text }
                : entry,
            )
          : [
              ...state.entries,
              { kind: event.kind, id: event.id, text: event.text },
            ];
      return { ...state, entries };
    }
    case "permission":
      return { ...state, permissions: [...state.permissions, event.request] };
    case "permission_done":
      return {
        ...state,
        permissions: state.permissions.filter(
          (request) => request.id !== event.id,
        ),
      };
  }
}

/** What the editor's chat reaches through the daemon. */
export interface ChatController {
  state(): ChatState;
  subscribe(listener: (event: ChatEvent) => void): () => void;
  /** Starts a conversation with the agent, ending any other one. */
  start(agent: ChatAgent): Promise<void>;
  /** Ends the conversation and stops the agent. */
  stop(): Promise<void>;
  send(text: string): Promise<void>;
  /** Stops the agent's current answer; the conversation goes on. */
  cancel(): void;
  /** `optionId` null declines without choosing any of the agent's options. */
  answer(permissionId: string, optionId: string | null): void;
}

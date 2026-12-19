import {
  AgentApp,
  type ClientConnection,
  client,
  type McpServer,
  PROTOCOL_VERSION,
  RequestError,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionUpdate,
  type Stream,
} from "@agentclientprotocol/sdk";
import {
  applyChatEvent,
  CHAT_AGENT_LABELS,
  type ChatAgent,
  type ChatController,
  type ChatEntry,
  type ChatEvent,
  type ChatState,
  EMPTY_CHAT,
} from "@motif/session";

/** A running agent, as the chat host talks to it. */
export interface AgentLink {
  /** What the ACP client connects to: the agent's stdio, or an agent in this process in tests. */
  target: Stream | AgentApp;
  /** Resolves when the agent exits, with the end of what it printed to stderr. */
  exited: Promise<string>;
  kill(): void;
  /** How the user signs in to this agent, for when it says it needs that first. */
  loginHelp: string;
}

/** Starts an agent's ACP server; rejects with a message for the user when it cannot. */
export type LaunchAgent = (agent: ChatAgent) => Promise<AgentLink>;

export interface ChatHostOptions {
  projectDirectory: string;
  version: string;
  launch: LaunchAgent;
  /** The Motif MCP server for the agent: over HTTP when it supports that, else over stdio. */
  mcpServers(http: boolean): McpServer[];
  log?: (message: string) => void;
}

export interface ChatHost extends ChatController {
  /** Stops the agent, for when the daemon shuts down. */
  close(): Promise<void>;
}

/** The user's answer to a question from the agent, or "cancelled" when the turn ended. */
type Choice = { optionId: string } | "decline" | "cancelled";

interface Run {
  agent: ChatAgent;
  link: AgentLink;
  connection: ClientConnection;
  sessionId: string | null;
}

/** ACP's "Authentication required" error. */
const AUTH_REQUIRED = -32000;

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** The text of a streamed content block; other kinds (images, resources) are not shown. */
function chunkText(update: SessionUpdate): string | null {
  if (
    (update.sessionUpdate === "agent_message_chunk" ||
      update.sessionUpdate === "agent_thought_chunk") &&
    update.content.type === "text"
  ) {
    return update.content.text;
  }
  return null;
}

/**
 * The project's agent chat: runs one agent at a time over the Agent Client Protocol and
 * keeps the conversation every editor shows. The agent edits the document through
 * Motif's own MCP server, so its edits land in the activity list like any other agent's.
 */
export function createChatHost(options: ChatHostOptions): ChatHost {
  const log = options.log ?? (() => {});
  const listeners = new Set<(event: ChatEvent) => void>();
  let state: ChatState = EMPTY_CHAT;
  let run: Run | null = null;
  /** Bumped by every start and stop, so a stopped agent's late messages are dropped. */
  let generation = 0;
  let nextId = 1;
  /** The entry streamed text is being added to, until something else comes in between. */
  let streaming: { kind: "agent" | "thought"; id: string } | null = null;
  const answers = new Map<string, (choice: Choice) => void>();

  const emit = (event: ChatEvent): void => {
    state = applyChatEvent(state, event);
    for (const listener of listeners) {
      listener(event);
    }
  };
  const newId = (prefix: string): string => `${prefix}${nextId++}`;
  const notice = (text: string): void =>
    emit({ type: "entry", entry: { kind: "notice", id: newId("n"), text } });
  const current = (expected: number): Run | null =>
    generation === expected ? run : null;

  const dropAnswers = (): void => {
    for (const answer of [...answers.values()]) {
      answer("cancelled");
    }
  };

  const onUpdate = (update: SessionUpdate): void => {
    const text = chunkText(update);
    if (text !== null) {
      const kind =
        update.sessionUpdate === "agent_thought_chunk" ? "thought" : "agent";
      if (streaming?.kind !== kind) {
        streaming = { kind, id: newId(kind === "agent" ? "a" : "t") };
      }
      emit({ type: "append", id: streaming.id, kind, text });
      return;
    }
    if (
      update.sessionUpdate === "tool_call" ||
      update.sessionUpdate === "tool_call_update"
    ) {
      streaming = null;
      const id = `tool:${update.toolCallId}`;
      const before = state.entries.find(
        (entry): entry is Extract<ChatEntry, { kind: "tool" }> =>
          entry.id === id && entry.kind === "tool",
      );
      emit({
        type: "entry",
        entry: {
          kind: "tool",
          id,
          title: update.title ?? before?.title ?? "Tool",
          toolKind: update.kind ?? before?.toolKind ?? "other",
          status: update.status ?? before?.status ?? "pending",
        },
      });
    }
  };

  /** Shows the agent's question and waits for the user's answer. */
  const ask = (
    request: RequestPermissionRequest,
    signal: AbortSignal,
  ): Promise<RequestPermissionResponse> =>
    new Promise((resolve) => {
      const id = newId("p");
      const options = request.options.map((option) => ({
        id: option.optionId,
        label: option.name,
        kind: option.kind,
      }));
      const declineId =
        options.find((option) => option.kind === "reject_once")?.id ??
        options.find((option) => option.kind.startsWith("reject"))?.id ??
        null;
      const finish = (choice: Choice): void => {
        if (!answers.delete(id)) {
          return;
        }
        signal.removeEventListener("abort", onAbort);
        emit({ type: "permission_done", id });
        // Declining picks the agent's own "reject" option, so the turn goes on without it.
        const chosen =
          choice === "cancelled"
            ? null
            : choice === "decline"
              ? declineId
              : choice.optionId;
        resolve({
          outcome: chosen
            ? { outcome: "selected", optionId: chosen }
            : { outcome: "cancelled" },
        });
      };
      const onAbort = (): void => finish("cancelled");
      answers.set(id, finish);
      signal.addEventListener("abort", onAbort);
      emit({
        type: "permission",
        request: {
          id,
          title: request.toolCall.title ?? "Use a tool",
          options,
        },
      });
    });

  const end = (): Run | null => {
    const ended = run;
    run = null;
    generation++;
    streaming = null;
    dropAnswers();
    if (ended) {
      ended.connection.close();
      ended.link.kill();
    }
    return ended;
  };

  const start = async (agent: ChatAgent): Promise<void> => {
    end();
    const started = generation;
    emit({
      type: "reset",
      state: { ...EMPTY_CHAT, agent, status: "starting" },
    });
    let link: AgentLink;
    try {
      link = await options.launch(agent);
    } catch (error) {
      if (generation === started) {
        emit({ type: "status", status: "failed", error: message(error) });
      }
      return;
    }
    if (generation !== started) {
      link.kill();
      return;
    }
    const app = client({ name: "motif" })
      .onNotification("session/update", ({ params }) => {
        if (current(started)?.sessionId === params.sessionId) {
          onUpdate(params.update);
        }
      })
      .onRequest("session/request_permission", ({ params, signal }) =>
        current(started)
          ? ask(params, signal)
          : { outcome: { outcome: "cancelled" } },
      );
    const connection =
      link.target instanceof AgentApp
        ? app.connect(link.target)
        : app.connect(link.target);
    run = { agent, link, connection, sessionId: null };
    void link.exited.then((stderr) => {
      if (!current(started)) {
        return;
      }
      log(`${CHAT_AGENT_LABELS[agent]} exited: ${stderr}`);
      end();
      const tail = stderr.trim().split("\n").slice(-3).join("\n");
      emit({
        type: "status",
        status: "failed",
        error: `${CHAT_AGENT_LABELS[agent]} stopped.${tail ? `\n${tail}` : ""}`,
      });
    });

    try {
      const init = await connection.agent.request("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        // Agents use their own file and terminal tools; Motif offers only its MCP server.
        clientCapabilities: {},
        clientInfo: { name: "motif", title: "Motif", version: options.version },
      });
      const session = await connection.agent.request("session/new", {
        cwd: options.projectDirectory,
        mcpServers: options.mcpServers(
          init.agentCapabilities?.mcpCapabilities?.http === true,
        ),
      });
      const live = current(started);
      if (!live) {
        return;
      }
      live.sessionId = session.sessionId;
      emit({ type: "status", status: "ready", error: null });
    } catch (error) {
      if (!current(started)) {
        return;
      }
      end();
      if (error instanceof RequestError && error.code === AUTH_REQUIRED) {
        emit({ type: "status", status: "needs_login", error: link.loginHelp });
      } else {
        emit({ type: "status", status: "failed", error: message(error) });
      }
    }
  };

  const send = async (text: string): Promise<void> => {
    const live = run;
    if (!live?.sessionId || state.status !== "ready") {
      throw new Error(
        state.status === "working"
          ? "The agent is still answering. Stop it or wait."
          : "Start a chat with an agent first.",
      );
    }
    const started = generation;
    const sessionId = live.sessionId;
    streaming = null;
    emit({ type: "entry", entry: { kind: "user", id: newId("u"), text } });
    emit({ type: "status", status: "working", error: null });
    try {
      const result = await live.connection.agent.request("session/prompt", {
        sessionId,
        prompt: [{ type: "text", text }],
      });
      if (!current(started)) {
        return;
      }
      if (result.stopReason === "refusal") {
        notice("The agent declined to answer.");
      } else if (result.stopReason === "max_tokens") {
        notice("The agent ran out of room for its answer.");
      } else if (result.stopReason === "max_turn_requests") {
        notice("The agent reached its limit of steps for one message.");
      }
    } catch (error) {
      if (!current(started)) {
        return;
      }
      if (error instanceof RequestError && error.code === AUTH_REQUIRED) {
        notice(live.link.loginHelp);
      } else {
        notice(message(error));
      }
    }
    streaming = null;
    emit({ type: "status", status: "ready", error: null });
  };

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start,
    async stop() {
      if (end()) {
        emit({ type: "status", status: "idle", error: null });
      }
    },
    send,
    cancel() {
      const sessionId = run?.sessionId;
      if (!run || !sessionId) {
        return;
      }
      dropAnswers();
      void run.connection.agent
        .notify("session/cancel", { sessionId })
        .catch(() => {});
    },
    answer(permissionId, optionId) {
      answers.get(permissionId)?.(optionId === null ? "decline" : { optionId });
    },
    async close() {
      end();
    },
  };
}

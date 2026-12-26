import {
  CHAT_AGENT_LABELS,
  CHAT_AGENTS,
  type ChatAgent,
  type ChatEntry,
  type ChatState,
  MAX_CHAT_MESSAGE_LENGTH,
  type PermissionRequest,
} from "@motif/session";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AgentIcon } from "../activity/agent-icon";
import type { DocumentClient } from "../session/document-client";
import {
  Check,
  CircleAlert,
  CircleDashed,
  LoaderCircle,
  MessageSquare,
  Send,
  Square,
  X,
} from "../ui/pixel-icons";

const STATUS_TEXT: Record<ChatState["status"], string> = {
  idle: "Not started",
  starting: "Starting…",
  ready: "Ready",
  working: "Working…",
  needs_login: "Sign-in needed",
  failed: "Stopped",
};

function ToolStatusIcon({
  status,
}: {
  status: Extract<ChatEntry, { kind: "tool" }>["status"];
}) {
  switch (status) {
    case "completed":
      return <Check size={12} aria-hidden />;
    case "failed":
      return <X size={12} aria-hidden />;
    case "in_progress":
      return <LoaderCircle size={12} className="spin" aria-hidden />;
    default:
      return <CircleDashed size={12} aria-hidden />;
  }
}

function Entry({ entry, agent }: { entry: ChatEntry; agent: string }) {
  switch (entry.kind) {
    case "user":
      return <li className="chat-entry chat-user">{entry.text}</li>;
    case "agent":
      return (
        <li className="chat-entry chat-agent">
          <span className="chat-avatar" aria-hidden>
            <AgentIcon name={agent} size={12} />
          </span>
          <div className="chat-text">{entry.text}</div>
        </li>
      );
    case "thought":
      return (
        <li className="chat-entry chat-thought">
          <details>
            <summary>Thinking</summary>
            <div className="chat-text">{entry.text}</div>
          </details>
        </li>
      );
    case "tool":
      return (
        <li className={`chat-entry chat-tool ${entry.status}`}>
          <ToolStatusIcon status={entry.status} />
          <span className="tool-title">{entry.title}</span>
        </li>
      );
    case "notice":
      return (
        <li className="chat-entry chat-notice">
          <CircleAlert size={12} aria-hidden />
          <span>{entry.text}</span>
        </li>
      );
  }
}

function Question({
  request,
  onAnswer,
}: {
  request: PermissionRequest;
  onAnswer(optionId: string | null): void;
}) {
  return (
    <div className="chat-question" role="alert">
      <div className="chat-question-title">
        The agent wants to: <strong>{request.title}</strong>
      </div>
      <div className="chat-question-options">
        {request.options.map((option) => (
          <button
            key={option.id}
            type="button"
            className={
              option.kind.startsWith("allow")
                ? "small-button primary"
                : "small-button"
            }
            onClick={() => onAnswer(option.id)}
          >
            {option.label}
          </button>
        ))}
        {request.options.length === 0 && (
          <button
            type="button"
            className="small-button"
            onClick={() => onAnswer(null)}
          >
            Decline
          </button>
        )}
      </div>
    </div>
  );
}

/** Talks to the user's coding agent from inside Motif; its edits land in the activity list. */
export function ChatPanel({
  client,
  chat,
  tabs,
}: {
  client: DocumentClient;
  chat: ChatState;
  /** The panel switcher shown in place of a title. */
  tabs: ReactNode;
}) {
  const [picked, setPicked] = useState<ChatAgent>(chat.agent ?? "antigravity");
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLOListElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const running =
    chat.status === "starting" ||
    chat.status === "ready" ||
    chat.status === "working";
  const agentName = chat.agent ? CHAT_AGENT_LABELS[chat.agent] : "Agent";
  const lastEntry = chat.entries.at(-1);
  const scrollKey = `${chat.entries.length}:${lastEntry && "text" in lastEntry ? lastEntry.text.length : 0}:${chat.permissions.length}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: scrollKey changes whenever new text arrives.
  useEffect(() => {
    const list = listRef.current;
    if (list) {
      list.scrollTop = list.scrollHeight;
    }
  }, [scrollKey]);

  // In a short window the sidebar scrolls, and a question must not wait below its edge.
  const waiting = chat.permissions.length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new question brings the chat into sight.
  useEffect(() => {
    panelRef.current?.scrollIntoView({ block: "end" });
  }, [waiting]);

  const submit = (): void => {
    const text = draft.trim();
    if (!text || chat.status !== "ready") {
      return;
    }
    client.sendChat(text);
    setDraft("");
  };

  return (
    <section className="panel chat" ref={panelRef}>
      <header className="panel-header">
        {tabs}
        <span className={`chat-status ${chat.status}`}>
          {STATUS_TEXT[chat.status]}
        </span>
      </header>

      <div className="chat-agent-bar">
        <select
          aria-label="Agent"
          value={running && chat.agent ? chat.agent : picked}
          disabled={running}
          onChange={(event) => setPicked(event.target.value as ChatAgent)}
        >
          {CHAT_AGENTS.map((agent) => (
            <option key={agent} value={agent}>
              {CHAT_AGENT_LABELS[agent]}
            </option>
          ))}
        </select>
        {running ? (
          <button
            type="button"
            className="small-button"
            onClick={client.stopChat}
          >
            End chat
          </button>
        ) : (
          <button
            type="button"
            className="small-button primary"
            onClick={() => client.startChat(picked)}
          >
            {chat.status === "idle" && chat.entries.length === 0
              ? "Start"
              : "Start again"}
          </button>
        )}
      </div>

      {chat.error && (
        <div
          className={
            chat.status === "needs_login" ? "callout warning" : "callout error"
          }
        >
          <CircleAlert size={16} aria-hidden />
          <div className="chat-text">{chat.error}</div>
        </div>
      )}

      {chat.entries.length === 0 && !chat.error ? (
        <div className="empty-state">
          <MessageSquare size={24} aria-hidden />
          <p>
            Chat with your coding agent here. It draws in this project through
            Motif, so each change shows up in Activity, where you can revert it.
            Select a region first to point it at one part.
          </p>
        </div>
      ) : (
        <ol className="chat-entries" ref={listRef}>
          {chat.entries.map((entry) => (
            <Entry key={entry.id} entry={entry} agent={agentName} />
          ))}
          {chat.status === "working" && chat.permissions.length === 0 && (
            <li className="chat-entry chat-working">
              <LoaderCircle size={12} className="spin" aria-hidden />
              {agentName} is working…
            </li>
          )}
        </ol>
      )}

      {chat.permissions.map((request) => (
        <Question
          key={request.id}
          request={request}
          onAnswer={(optionId) => client.answerChat(request.id, optionId)}
        />
      ))}

      <form
        className="chat-composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <textarea
          value={draft}
          rows={3}
          maxLength={MAX_CHAT_MESSAGE_LENGTH}
          disabled={!running}
          placeholder={
            running
              ? `Ask ${agentName} to draw or animate something…`
              : "Start a chat to send messages."
          }
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              submit();
            }
          }}
        />
        {chat.status === "working" ? (
          <button
            type="button"
            className="chat-send"
            title="Stop the answer"
            aria-label="Stop the answer"
            onClick={client.cancelChat}
          >
            <Square size={13} aria-hidden />
          </button>
        ) : (
          <button
            type="submit"
            className="chat-send"
            title="Send (Enter)"
            aria-label="Send"
            disabled={chat.status !== "ready" || !draft.trim()}
          >
            <Send size={13} aria-hidden />
          </button>
        )}
      </form>
    </section>
  );
}

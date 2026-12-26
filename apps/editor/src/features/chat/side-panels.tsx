import { useState } from "react";
import { ActivityPanel } from "../activity/activity-panel";
import type { DocumentClient, DocumentState } from "../session/document-client";
import { ChatPanel } from "./chat-panel";

/** The bottom of the sidebar: the activity list, and the agent chat where the daemon runs one. */
export function SidePanels({
  client,
  state,
  onConnectAgent,
}: {
  client: DocumentClient;
  state: DocumentState;
  onConnectAgent?(): void;
}) {
  const [shown, setShown] = useState<"activity" | "chat">("activity");
  if (!state.hello?.chat) {
    return (
      <ActivityPanel
        history={state.history}
        onRevert={client.revert}
        onConnectAgent={onConnectAgent}
      />
    );
  }
  const waiting = shown !== "chat" && state.chat.permissions.length > 0;
  const tabs = (
    <div className="side-tabs" role="tablist">
      <button
        type="button"
        role="tab"
        className="side-tab"
        aria-selected={shown === "activity"}
        onClick={() => setShown("activity")}
      >
        Activity
      </button>
      <button
        type="button"
        role="tab"
        className="side-tab"
        aria-selected={shown === "chat"}
        onClick={() => setShown("chat")}
      >
        Agent
        {waiting && (
          <span
            className="badge"
            title="The agent is waiting for your answer"
          />
        )}
      </button>
    </div>
  );
  return shown === "chat" ? (
    <ChatPanel client={client} chat={state.chat} tabs={tabs} />
  ) : (
    <ActivityPanel
      history={state.history}
      onRevert={client.revert}
      onConnectAgent={onConnectAgent}
      tabs={tabs}
    />
  );
}

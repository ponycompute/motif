import { agentBrand, type TransactionSummary } from "@motif/session";
import type { ReactNode } from "react";
import { Bot, RotateCcw, User } from "../ui/pixel-icons";
import { AgentIcon } from "./agent-icon";

interface ActivityPanelProps {
  history: TransactionSummary[];
  onRevert(transactionId: string): void;
  /** Opens the agent settings; left out where there is no project to connect one to. */
  onConnectAgent?(): void;
  /** A panel switcher shown in place of the title. */
  tabs?: ReactNode;
}

function describe(entry: TransactionSummary): string {
  const parts: string[] = [];
  if (entry.bounds) {
    const { x, y, width, height } = entry.bounds;
    parts.push(
      `${entry.changedPixels} px · x ${x}–${x + width - 1}, y ${y}–${y + height - 1}`,
    );
  }
  if (entry.changes.includes("palette")) {
    parts.push("palette");
  }
  if (entry.changes.includes("structure")) {
    parts.push("structure");
  }
  return parts.join(" · ") || "no change";
}

/** Everything that happened to the document, newest first, with who did it. */
export function ActivityPanel({
  history,
  onRevert,
  onConnectAgent,
  tabs,
}: ActivityPanelProps) {
  const edits = history.filter((entry) => entry.kind === "edit").reverse();
  const agentEdits = edits.filter(
    (entry) => entry.actor.kind === "agent",
  ).length;
  return (
    <section className="panel activity">
      <header className="panel-header">
        {tabs ?? <h2>Activity</h2>}
        {edits.length > 0 && (
          <span className="panel-meta">
            {edits.length} {edits.length === 1 ? "edit" : "edits"} ·{" "}
            {agentEdits} by {agentEdits === 1 ? "an agent" : "agents"}
          </span>
        )}
      </header>
      {edits.length === 0 ? (
        <div className="empty-state">
          <Bot size={24} aria-hidden />
          <p>
            Nothing yet. Draw on the canvas, or ask your coding agent to draw
            something. Its edits show up here as it makes them, and you can
            revert any one of them.
          </p>
          {onConnectAgent && (
            <button
              type="button"
              className="small-button"
              onClick={onConnectAgent}
            >
              Connect an agent
            </button>
          )}
        </div>
      ) : (
        <ol className="entries">
          {edits.map((entry) => {
            return (
              <li
                key={entry.id}
                className={`entry ${entry.actor.kind}${entry.reverted ? " reverted" : ""}`}
              >
                <span
                  className={
                    entry.actor.kind === "agent" && agentBrand(entry.actor.name)
                      ? "avatar branded"
                      : "avatar"
                  }
                  aria-hidden
                >
                  {entry.actor.kind === "agent" ? (
                    <AgentIcon name={entry.actor.name} />
                  ) : (
                    <User size={13} />
                  )}
                </span>
                <div className="entry-body">
                  <div className="entry-title">
                    <span className="actor">{entry.actor.name}</span>
                    <span className="label">{entry.label}</span>
                  </div>
                  <div className="detail">
                    {entry.id} · {describe(entry)}
                  </div>
                </div>
                {entry.reverted ? (
                  <span className="status">Reverted</span>
                ) : (
                  <button
                    type="button"
                    className="revert"
                    aria-label={`Revert ${entry.label}`}
                    title="Revert this edit"
                    onClick={() => onRevert(entry.id)}
                  >
                    <RotateCcw size={13} aria-hidden />
                    Revert
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

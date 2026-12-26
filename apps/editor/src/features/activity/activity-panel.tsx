import { agentBrand, type TransactionSummary } from "@motif/session";
import { type ReactNode, useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  User,
} from "../ui/pixel-icons";
import { type ActivityItem, activityItems } from "./activity-items";
import { AgentIcon } from "./agent-icon";

interface ActivityPanelProps {
  history: TransactionSummary[];
  /** `wholeTask` reverts everything done for the same request. */
  onRevert(transactionId: string, wholeTask?: boolean): void;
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

function Avatar({ actor }: { actor: TransactionSummary["actor"] }) {
  const branded = actor.kind === "agent" && agentBrand(actor.name);
  return (
    <span className={branded ? "avatar branded" : "avatar"} aria-hidden>
      {actor.kind === "agent" ? (
        <AgentIcon name={actor.name} />
      ) : (
        <User size={13} />
      )}
    </span>
  );
}

function RevertButton({
  label,
  title,
  onClick,
}: {
  label: string;
  title: string;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      className="revert"
      aria-label={`Revert ${label}`}
      title={title}
      onClick={onClick}
    >
      <RotateCcw size={13} aria-hidden />
      Revert
    </button>
  );
}

function EditEntry({
  entry,
  onRevert,
}: {
  entry: TransactionSummary;
  onRevert: ActivityPanelProps["onRevert"];
}) {
  return (
    <li
      className={`entry ${entry.actor.kind}${entry.reverted ? " reverted" : ""}`}
    >
      <Avatar actor={entry.actor} />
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
        <RevertButton
          label={entry.label}
          title="Revert this edit"
          onClick={() => onRevert(entry.id)}
        />
      )}
    </li>
  );
}

/** Everything one request took, as one step; it opens to show the edits one by one. */
function TaskEntry({
  label,
  edits,
  onRevert,
}: Extract<ActivityItem, { kind: "task" }> & {
  onRevert: ActivityPanelProps["onRevert"];
}) {
  const [open, setOpen] = useState(false);
  const { actor } = edits[0];
  const inEffect = edits.filter((edit) => !edit.reverted);
  const pixels = edits.reduce((sum, edit) => sum + edit.changedPixels, 0);
  const reverted = edits.length - inEffect.length;
  return (
    <li>
      <div
        className={`entry ${actor.kind}${inEffect.length === 0 ? " reverted" : ""}`}
      >
        <Avatar actor={actor} />
        <div className="entry-body">
          <div className="entry-title">
            <span className="actor">{actor.name}</span>
            <span className="label" title={label}>
              {label}
            </span>
          </div>
          <button
            type="button"
            className="detail task-toggle"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {edits.length} edits · {pixels} px
            {reverted > 0 && inEffect.length > 0 && ` · ${reverted} reverted`}
          </button>
        </div>
        {inEffect.length === 0 ? (
          <span className="status">Reverted</span>
        ) : (
          <RevertButton
            label={`all of ${label}`}
            title="Revert everything done for this request"
            onClick={() => onRevert(inEffect[0].id, true)}
          />
        )}
      </div>
      {open && (
        <ol className="task-edits">
          {edits.map((edit) => (
            <EditEntry key={edit.id} entry={edit} onRevert={onRevert} />
          ))}
        </ol>
      )}
    </li>
  );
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
            revert any one of them, or a whole request at once.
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
          {activityItems(history).map((item) =>
            item.kind === "edit" ? (
              <EditEntry
                key={item.edit.id}
                entry={item.edit}
                onRevert={onRevert}
              />
            ) : (
              <TaskEntry key={item.id} {...item} onRevert={onRevert} />
            ),
          )}
        </ol>
      )}
    </section>
  );
}

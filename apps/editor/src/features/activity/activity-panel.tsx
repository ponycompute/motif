import type { TransactionSummary } from "@motif/session";

interface ActivityPanelProps {
  history: TransactionSummary[];
  onRevert(transactionId: string): void;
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
    parts.push("layers / frames");
  }
  return parts.join(" · ") || "no change";
}

/** Everything that happened to the document, newest first, with who did it. */
export function ActivityPanel({ history, onRevert }: ActivityPanelProps) {
  const edits = history.filter((entry) => entry.kind === "edit").reverse();
  return (
    <section className="panel activity">
      <h2>Activity</h2>
      {edits.length === 0 ? (
        <p className="hint">
          Nothing yet. Draw on the canvas, or ask your coding agent to draw
          something.
        </p>
      ) : (
        <ol>
          {edits.map((entry) => (
            <li
              key={entry.id}
              className={entry.reverted ? "entry reverted" : "entry"}
            >
              <span className={`badge ${entry.actor.kind}`}>
                {entry.actor.name}
              </span>
              <span className="label">{entry.label}</span>
              <span className="detail">
                {entry.id} · {describe(entry)}
              </span>
              {entry.reverted ? (
                <span className="status">Reverted</span>
              ) : (
                <button type="button" onClick={() => onRevert(entry.id)}>
                  Revert
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

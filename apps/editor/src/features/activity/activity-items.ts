import type { TransactionSummary } from "@motif/session";

/** One row of the activity list: a single edit, or everything done for one request. */
export type ActivityItem =
  | { kind: "edit"; edit: TransactionSummary }
  | {
      kind: "task";
      id: string;
      label: string;
      /** Newest first, and always more than one. */
      edits: TransactionSummary[];
    };

/**
 * Newest first. A request that took several edits becomes one item, where its latest edit
 * is; what others did in between stays on its own.
 */
export function activityItems(
  history: readonly TransactionSummary[],
): ActivityItem[] {
  const edits = history.filter((entry) => entry.kind === "edit").reverse();
  const tasks = new Map<string, TransactionSummary[]>();
  for (const edit of edits) {
    if (edit.task) {
      const members = tasks.get(edit.task.id);
      if (members) {
        members.push(edit);
      } else {
        tasks.set(edit.task.id, [edit]);
      }
    }
  }
  return edits.flatMap((edit): ActivityItem[] => {
    const members = edit.task && tasks.get(edit.task.id);
    if (!edit.task || !members || members.length === 1) {
      return [{ kind: "edit", edit }];
    }
    return members[0] === edit
      ? [{ kind: "task", ...edit.task, edits: members }]
      : [];
  });
}

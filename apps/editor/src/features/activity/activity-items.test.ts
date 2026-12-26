import { expect, test } from "bun:test";
import type { TransactionSummary } from "@motif/session";
import { activityItems } from "./activity-items";

function entry(
  seq: number,
  task?: string,
  kind: TransactionSummary["kind"] = "edit",
): TransactionSummary {
  return {
    id: `T${seq}`,
    seq,
    actor: { kind: "agent", id: "agent:1", name: "Claude Code" },
    label: `edit ${seq}`,
    kind,
    task: task ? { id: task, label: `task ${task}` } : undefined,
    changes: ["pixels"],
    changedPixels: 1,
    bounds: null,
    reverted: false,
  };
}

test("edits of one task are one item, at the latest of them, and the rest stay apart", () => {
  const items = activityItems([
    entry(1, "a"),
    entry(2),
    entry(3, "a"),
    entry(4, "b"),
    entry(5, undefined, "undo"),
  ]);
  expect(
    items.map((item) =>
      item.kind === "edit" ? item.edit.id : item.edits.map((edit) => edit.id),
    ),
  ).toEqual(["T4", ["T3", "T1"], "T2"]);
});

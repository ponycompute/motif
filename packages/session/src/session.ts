import {
  type Actor,
  applyOps,
  type Clip,
  MotifError,
  type Op,
  type Patch,
  revertPatches,
  type Sprite,
  type Task,
  type Transaction,
} from "@motif/core";

export type SessionEvent =
  | { type: "committed"; transaction: Transaction }
  /** The document was replaced; history starts over. */
  | { type: "reset"; sprite: Sprite };

export interface Submission {
  /** Shown to the human in the activity list. */
  label: string;
  ops: Op[];
  /**
   * The request this is part of, in the actor's words. Edits an actor makes under the same
   * task can be reverted together.
   */
  task?: string;
  /** Pixel ops change nothing outside this region. */
  clip?: Clip;
}

/** What the human at the editor is looking at and pointing to. Not part of the document. */
export interface Presence {
  layer: string;
  frame: string;
  /** The palette index they are painting with. */
  color: number;
  selection: Clip | null;
}

export interface RevertScope {
  /** Every edit of the same task that is still in effect, in one step, rather than just the one. */
  wholeTask?: boolean;
}

export interface RevertOutcome {
  transaction: Transaction;
  restoredPixels: number;
  /** Pixels left alone because someone drew over them since. */
  skippedPixels: number;
}

/**
 * The authoritative document: one sprite, and the single ordered log of everything humans
 * and agents did to it. Every change goes through here, so every client sees one order.
 */
export interface Session {
  getSprite(): Sprite;
  /** Sequence number of the latest transaction; 0 before the first one. */
  getSeq(): number;
  getHistory(): readonly Transaction[];
  isReverted(transactionId: string): boolean;
  /** Applies the ops as one transaction. Returns null when they changed nothing. */
  submit(actor: Actor, submission: Submission): Transaction | null;
  /** Reverts one edit, or the task it belongs to, whoever made it. `actor` is who asked for the revert. */
  revert(
    actor: Actor,
    transactionId: string,
    scope?: RevertScope,
  ): RevertOutcome;
  /** Reverts the actor's own latest edit that is still in effect. Null when there is none. */
  undo(actor: Actor, scope?: RevertScope): RevertOutcome | null;
  /** Re-applies the actor's latest undo, unless they have made a new edit since. */
  redo(actor: Actor): RevertOutcome | null;
  reset(sprite: Sprite): void;
  /** Null when no editor is open. */
  getPresence(): Presence | null;
  setPresence(presence: Presence | null): void;
  subscribe(listener: (event: SessionEvent) => void): () => void;
}

export function createSession(options: { sprite: Sprite }): Session {
  let sprite = options.sprite;
  let seq = 0;
  let history: Transaction[] = [];
  const reverted = new Set<string>();
  let presence: Presence | null = null;
  const listeners = new Set<(event: SessionEvent) => void>();

  const emit = (event: SessionEvent): void => {
    for (const listener of listeners) {
      listener(event);
    }
  };

  const record = (
    fields: Pick<
      Transaction,
      "actor" | "label" | "kind" | "ops" | "patches" | "task" | "revertOf"
    >,
  ): Transaction => {
    seq += 1;
    const transaction: Transaction = { id: `T${seq}`, seq, ...fields };
    history.push(transaction);
    emit({ type: "committed", transaction });
    return transaction;
  };

  const applyRevert = (
    actor: Actor,
    kind: "undo" | "redo",
    label: string,
    patches: readonly Patch[],
    targets: string[],
    protectOthersWork = false,
  ): RevertOutcome => {
    const result = revertPatches(sprite, patches, {
      protectOthersWork,
    });
    for (const target of targets) {
      if (kind === "undo") {
        reverted.add(target);
      } else {
        reverted.delete(target);
      }
    }
    // Recorded even when every pixel was skipped, so clients learn the edit's new status.
    const transaction = record({
      actor,
      label,
      kind,
      ops: [],
      patches: result.patches,
      revertOf: targets,
    });
    return {
      transaction,
      restoredPixels: result.restoredPixels,
      skippedPixels: result.skippedPixels,
    };
  };

  const editsOfTask = (taskId: string): Transaction[] =>
    history.filter((transaction) => transaction.task?.id === taskId);

  /**
   * The task an edit belongs to: the actor's current one while the name stays the same. Once
   * all of it has been reverted, the same name means the request was made again.
   */
  const resolveTask = (actor: Actor, label: string): Task => {
    const current = [...history]
      .reverse()
      .find(
        (transaction) => transaction.actor.id === actor.id && transaction.task,
      )?.task;
    return current?.label === label &&
      editsOfTask(current.id).some((edit) => !reverted.has(edit.id))
      ? current
      : { id: `R${seq + 1}`, label };
  };

  const revertEdit = (
    actor: Actor,
    edit: Transaction,
    scope: RevertScope = {},
  ): RevertOutcome => {
    const { task } = edit;
    const edits =
      scope.wholeTask && task
        ? editsOfTask(task.id).filter((each) => !reverted.has(each.id))
        : [edit];
    return applyRevert(
      actor,
      "undo",
      `Revert "${scope.wholeTask && task ? task.label : edit.label}"`,
      edits.flatMap((each) => each.patches),
      edits.map((each) => each.id),
      scope.wholeTask,
    );
  };

  return {
    getSprite: () => sprite,
    getSeq: () => seq,
    getHistory: () => history,
    isReverted: (transactionId) => reverted.has(transactionId),

    submit(actor, submission) {
      const patches = applyOps(sprite, submission.ops, {
        clip: submission.clip,
      });
      if (patches.length === 0) {
        return null;
      }
      return record({
        actor,
        label: submission.label,
        kind: "edit",
        ops: submission.ops,
        patches,
        task: submission.task ? resolveTask(actor, submission.task) : undefined,
      });
    },

    revert(actor, transactionId, scope) {
      const edit = history.find(
        (transaction) => transaction.id === transactionId,
      );
      if (!edit) {
        throw new MotifError(
          "transaction_not_found",
          `No transaction "${transactionId}" in this document's history.`,
        );
      }
      if (edit.kind !== "edit") {
        throw new MotifError(
          "invalid_argument",
          `${transactionId} is itself an ${edit.kind}. Revert the edit it refers to (${edit.revertOf?.join(", ")}) instead.`,
        );
      }
      if (reverted.has(edit.id)) {
        throw new MotifError(
          "already_reverted",
          `${transactionId} is already reverted.`,
        );
      }
      return revertEdit(actor, edit, scope);
    },

    undo(actor, scope) {
      for (let index = history.length - 1; index >= 0; index--) {
        const candidate = history[index];
        if (
          candidate.actor.id === actor.id &&
          candidate.kind === "edit" &&
          !reverted.has(candidate.id)
        ) {
          return revertEdit(actor, candidate, scope);
        }
      }
      return null;
    },

    redo(actor) {
      for (let index = history.length - 1; index >= 0; index--) {
        const candidate = history[index];
        if (candidate.actor.id !== actor.id) {
          continue;
        }
        if (candidate.kind === "edit") {
          // A new edit ends the redo chain, as in any editor.
          return null;
        }
        if (
          candidate.kind === "undo" &&
          candidate.revertOf &&
          candidate.revertOf.every((id) => reverted.has(id))
        ) {
          return applyRevert(
            actor,
            "redo",
            candidate.label.replace(/^Revert/, "Redo"),
            candidate.patches,
            candidate.revertOf,
          );
        }
      }
      return null;
    },

    reset(next) {
      sprite = next;
      history = [];
      reverted.clear();
      emit({ type: "reset", sprite });
    },

    getPresence: () => presence,
    setPresence(next) {
      presence = next;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

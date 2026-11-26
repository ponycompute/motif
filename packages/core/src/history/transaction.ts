import { type ApplyOptions, applyOp } from "../ops/apply-op";
import type { Op, Patch } from "../ops/op";
import type { Sprite } from "../sprite/sprite";
import { forcePatch } from "./force-patch";

export interface Actor {
  kind: "human" | "agent";
  id: string;
  name: string;
}

/** The unit of undo and attribution: one human gesture or one agent tool call. */
export interface Transaction {
  id: string;
  /** Position in the document's single total order. */
  seq: number;
  actor: Actor;
  label: string;
  /** An "undo" reverts an edit; a "redo" reverts that undo. Both name the edit in `revertOf`. */
  kind: "edit" | "undo" | "redo";
  ops: Op[];
  patches: Patch[];
  /** The edit an undo or redo refers to. */
  revertOf?: string;
}

/**
 * Applies `ops` in order, all or nothing: if one throws, the ones before it are rolled
 * back and the error is rethrown.
 */
export function applyOps(
  sprite: Sprite,
  ops: readonly Op[],
  options: ApplyOptions = {},
): Patch[] {
  const patches: Patch[] = [];
  try {
    for (const op of ops) {
      const patch = applyOp(sprite, op, options);
      if (patch) {
        patches.push(patch);
      }
    }
  } catch (error) {
    for (let index = patches.length - 1; index >= 0; index--) {
      forcePatch(sprite, patches[index], "before");
    }
    throw error;
  }
  return patches;
}

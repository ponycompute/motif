import { describe, expect, test } from "bun:test";
import {
  type Actor,
  createSprite,
  deserializeSprite,
  encodeRows,
  getCel,
  type Op,
  type Sprite,
  serializeSprite,
} from "@motif/core";
import {
  appendSummary,
  applyWirePatches,
  summarizeTransaction,
  type TransactionSummary,
  toWirePatches,
} from "./protocol";
import { createSession, type SessionEvent } from "./session";

const TARGET = { layer: "L1", frame: "F1" };
const HUMAN: Actor = { kind: "human", id: "human", name: "You" };
const AGENT: Actor = { kind: "agent", id: "agent:1", name: "Claude" };

function newSprite(): Sprite {
  return createSprite({
    id: "s",
    name: "s",
    width: 4,
    height: 1,
    palette: ["#111111", "#222222"],
  });
}
function row(sprite: Sprite): string {
  return encodeRows(
    { width: 4, height: 1, pixels: getCel(sprite, TARGET).pixels },
    "compact",
  )[0];
}
const dot = (x: number, color: number): Op => ({
  type: "set_pixels",
  target: TARGET,
  pixels: [{ x, y: 0, color }],
});
const fillAll = (color: number): Op => ({
  type: "rect",
  target: TARGET,
  rect: { x: 0, y: 0, width: 4, height: 1 },
  color,
  filled: true,
});

describe("session", () => {
  test("numbers transactions in one order and skips submissions that change nothing", () => {
    const session = createSession({ sprite: newSprite() });
    const first = session.submit(AGENT, { label: "a", ops: [dot(0, 1)] });
    const noop = session.submit(HUMAN, { label: "same", ops: [dot(0, 1)] });
    const second = session.submit(HUMAN, { label: "b", ops: [dot(1, 2)] });
    expect([first?.id, noop, second?.id]).toEqual(["T1", null, "T2"]);
    expect(session.getSeq()).toBe(2);
  });

  test("undo only touches the actor's own edits", () => {
    const session = createSession({ sprite: newSprite() });
    session.submit(AGENT, { label: "agent fill", ops: [fillAll(1)] });
    session.submit(HUMAN, { label: "human dot", ops: [dot(3, 2)] });
    const outcome = session.undo(AGENT);
    expect(outcome?.transaction.revertOf).toBe("T1");
    expect(outcome?.skippedPixels).toBe(1);
    expect(row(session.getSprite())).toBe("...2");
    expect(session.undo(AGENT)).toBeNull();
  });

  test("undo walks back through an actor's edits and redo replays them in reverse", () => {
    const session = createSession({ sprite: newSprite() });
    session.submit(HUMAN, { label: "one", ops: [dot(0, 1)] });
    session.submit(HUMAN, { label: "two", ops: [dot(1, 2)] });
    session.undo(HUMAN);
    session.undo(HUMAN);
    expect(row(session.getSprite())).toBe("....");
    session.redo(HUMAN);
    expect(row(session.getSprite())).toBe("1...");
    session.redo(HUMAN);
    expect(row(session.getSprite())).toBe("12..");
    expect(session.redo(HUMAN)).toBeNull();
    session.undo(HUMAN);
    expect(row(session.getSprite())).toBe("1...");
  });

  test("a new edit ends the redo chain", () => {
    const session = createSession({ sprite: newSprite() });
    session.submit(HUMAN, { label: "one", ops: [dot(0, 1)] });
    session.undo(HUMAN);
    session.submit(HUMAN, { label: "two", ops: [dot(1, 2)] });
    expect(session.redo(HUMAN)).toBeNull();
  });

  test("anyone can revert a specific edit once; bad ids are coded errors", () => {
    const session = createSession({ sprite: newSprite() });
    session.submit(AGENT, { label: "agent fill", ops: [fillAll(1)] });
    const outcome = session.revert(HUMAN, "T1");
    expect(outcome.transaction.actor).toEqual(HUMAN);
    expect(session.isReverted("T1")).toBe(true);
    expect(row(session.getSprite())).toBe("....");
    expect(() => session.revert(HUMAN, "T1")).toThrow(/already reverted/);
    expect(() => session.revert(HUMAN, "T9")).toThrow(/No transaction "T9"/);
    expect(() => session.revert(HUMAN, "T2")).toThrow(/itself an undo/);
  });

  test("a rejected submission leaves no trace", () => {
    const session = createSession({ sprite: newSprite() });
    expect(() =>
      session.submit(AGENT, { label: "bad", ops: [dot(0, 1), dot(1, 77)] }),
    ).toThrow();
    expect(row(session.getSprite())).toBe("....");
    expect(session.getHistory()).toEqual([]);
  });

  test("a client that replays the wire messages converges on the server's document", () => {
    const session = createSession({ sprite: newSprite() });
    const replica = deserializeSprite(serializeSprite(session.getSprite()));
    let history: TransactionSummary[] = [];
    session.subscribe((event: SessionEvent) => {
      if (event.type === "committed") {
        applyWirePatches(replica, toWirePatches(event.transaction.patches));
        history = appendSummary(
          history,
          summarizeTransaction(event.transaction, false),
        );
      }
    });
    session.submit(AGENT, { label: "fill", ops: [fillAll(1)] });
    session.submit(HUMAN, { label: "dot", ops: [dot(2, 2)] });
    session.revert(HUMAN, "T1");
    session.redo(HUMAN);
    session.undo(HUMAN);
    expect(row(replica)).toBe(row(session.getSprite()));
    expect(
      history.map((entry) => [entry.id, entry.kind, entry.reverted]),
    ).toEqual([
      ["T1", "edit", false],
      ["T2", "edit", true],
      ["T3", "undo", false],
      ["T4", "redo", false],
      ["T5", "undo", false],
    ]);
    expect(history[0].changedPixels).toBe(4);
    expect(history[1].bounds).toEqual({ x: 2, y: 0, width: 1, height: 1 });
  });

  test("reset replaces the document and clears history", () => {
    const session = createSession({ sprite: newSprite() });
    session.submit(HUMAN, { label: "one", ops: [dot(0, 1)] });
    const events: string[] = [];
    session.subscribe((event) => events.push(event.type));
    session.reset(newSprite());
    expect(events).toEqual(["reset"]);
    expect(session.getHistory()).toEqual([]);
    expect(row(session.getSprite())).toBe("....");
    expect(
      session.submit(HUMAN, { label: "after", ops: [dot(0, 1)] })?.id,
    ).toBe("T2");
  });
});

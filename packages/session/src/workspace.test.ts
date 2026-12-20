import { expect, test } from "bun:test";
import { type Actor, createSprite } from "@motif/core";
import type { SessionEvent } from "./session";
import { createWorkspace, type WorkspaceEvent } from "./workspace";

const AGENT: Actor = { kind: "agent", id: "agent:a", name: "Claude Code" };

const sprite = (name: string, width = 4) =>
  createSprite({ id: name, name, width, height: 4, palette: ["#ff0000"] });

const dot = (x: number) => ({
  label: "dot",
  ops: [
    {
      type: "set_pixels" as const,
      target: { layer: "L1", frame: "F1" },
      pixels: [{ x, y: 0, color: 1 }],
    },
  ],
});

test("a project with nothing saved starts with one empty document", () => {
  const workspace = createWorkspace({
    documents: [],
    blank: () => sprite("Untitled"),
  });
  expect(workspace.list()).toEqual([
    { id: "D1", name: "Untitled", width: 4, height: 4 },
  ]);
  expect(workspace.activeId()).toBe("D1");
});

test("edits go to the tab in front, and each tab keeps its own history", () => {
  const workspace = createWorkspace({
    documents: [
      { id: "D1", sprite: sprite("hero") },
      { id: "D2", sprite: sprite("tiles") },
    ],
    active: "D2",
    blank: () => sprite("Untitled"),
  });
  workspace.session.submit(AGENT, dot(0));
  expect(workspace.get("D2")?.getHistory()).toHaveLength(1);
  expect(workspace.get("D1")?.getHistory()).toHaveLength(0);

  workspace.switchTo("D1");
  expect(workspace.session.getSprite().name).toBe("hero");
  expect(workspace.session.undo(AGENT)).toBeNull();
});

test("bringing a tab to the front tells the session's listeners, and the tabs change", () => {
  const workspace = createWorkspace({
    documents: [
      { id: "D1", sprite: sprite("hero") },
      { id: "D2", sprite: sprite("tiles") },
    ],
    blank: () => sprite("Untitled"),
  });
  const sessionEvents: SessionEvent[] = [];
  const events: WorkspaceEvent[] = [];
  workspace.session.subscribe((event) => sessionEvents.push(event));
  workspace.subscribe((event) => events.push(event));

  workspace.switchTo("D2");
  expect(sessionEvents.map((event) => event.type)).toEqual(["reset"]);
  expect(events).toEqual([
    {
      type: "tabs",
      documents: workspace.list(),
      active: "D2",
    },
  ]);

  // An edit in a tab behind does not reach the front's listeners.
  workspace.get("D1")?.submit(AGENT, dot(1));
  expect(sessionEvents).toHaveLength(1);
});

test("a new document opens as a new tab in front, numbered after the others", () => {
  const workspace = createWorkspace({
    documents: [{ id: "D3", sprite: sprite("hero") }],
    blank: () => sprite("Untitled"),
  });
  const opened: string[] = [];
  workspace.subscribe((event) => {
    if (event.type === "opened") {
      opened.push(event.id);
    }
  });
  const id = workspace.open(sprite("coin", 8));
  expect(id).toBe("D4");
  expect(opened).toEqual(["D4"]);
  expect(workspace.activeId()).toBe("D4");
  expect(workspace.session.getSprite().width).toBe(8);
});

test("closing the tab in front brings its neighbour forward; closing the last leaves an empty one", () => {
  const workspace = createWorkspace({
    documents: [
      { id: "D1", sprite: sprite("hero") },
      { id: "D2", sprite: sprite("tiles") },
    ],
    active: "D2",
    blank: () => sprite("Untitled"),
  });
  workspace.close("D2");
  expect(workspace.activeId()).toBe("D1");
  workspace.close("D1");
  expect(workspace.list()).toEqual([
    { id: "D3", name: "Untitled", width: 4, height: 4 },
  ]);
  expect(() => workspace.switchTo("D1")).toThrow('No open document "D1"');
});

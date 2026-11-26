import { expect, test } from "bun:test";
import { createKeptDaemons } from "./kept-daemons";

function setup() {
  let tick: (() => void) | null = null;
  const stopped: string[] = [];
  const kept = createKeptDaemons<{
    name: string;
    agents: number;
    activeAgents(): number;
  }>({
    stop: (daemon) => stopped.push(daemon.name),
    log: () => {},
    checkEveryMs: 1000,
    setInterval: (callback) => {
      tick = callback;
      return 1;
    },
    clearInterval: () => {
      tick = null;
    },
  });
  const daemon = (name: string, agents: number) => ({
    name,
    agents,
    activeAgents() {
      return this.agents;
    },
  });
  return {
    kept,
    stopped,
    daemon,
    tick: () => tick?.(),
    ticking: () => tick !== null,
  };
}

test("a kept daemon stops once its agents are gone, and the timer with it", () => {
  const { kept, stopped, daemon, tick, ticking } = setup();
  const game = daemon("game", 1);
  kept.keep("/game", game);
  expect(ticking()).toBe(true);
  tick();
  expect(stopped).toEqual([]);
  game.agents = 0;
  tick();
  expect(stopped).toEqual(["game"]);
  expect(kept.size()).toBe(0);
  expect(ticking()).toBe(false);
});

test("reopening the project takes its daemon back instead of starting another", () => {
  const { kept, stopped, daemon, ticking } = setup();
  const game = daemon("game", 1);
  kept.keep("/game", game);
  expect(kept.take("/game")).toBe(game);
  expect(kept.take("/game")).toBeUndefined();
  expect(ticking()).toBe(false);
  expect(stopped).toEqual([]);
});

test("drain hands every kept daemon over for quitting", () => {
  const { kept, daemon } = setup();
  kept.keep("/a", daemon("a", 1));
  kept.keep("/b", daemon("b", 2));
  expect(kept.drain().map((entry) => entry.name)).toEqual(["a", "b"]);
  expect(kept.size()).toBe(0);
});

import { expect, test } from "bun:test";
import { createSession } from "@motif/session";
import { blankDemoSprite, createDemoAgent } from "./demo-agent";
import type { DemoCommand } from "./messages";

/** Runs prompts one after another, as the page does, and collects the tools they call. */
async function play(commands: DemoCommand[]) {
  const session = createSession({ sprite: blankDemoSprite() });
  const tools: string[] = [];
  const texts: string[] = [];
  let finished = (): void => {};
  const agent = createDemoAgent(
    session,
    ({ busy, text }) => {
      texts.push(text);
      if (!busy) finished();
    },
    ({ tool }) => tools.push(tool),
    0,
  );
  for (const command of commands) {
    await new Promise<void>((resolve) => {
      finished = resolve;
      agent.run(command);
    });
  }
  return { sprite: session.getSprite(), tools, texts };
}

test("the ground is a tilemap under the slime, on every frame", async () => {
  for (const order of [
    ["slime", "ground", "idle", "eyes"],
    ["slime", "idle", "eyes", "ground"],
  ] as DemoCommand[][]) {
    const { sprite, tools } = await play(order);
    expect(sprite.layers.map((layer) => Boolean(layer.tileset))).toEqual([
      true,
      false,
    ]);
    expect(sprite.frames).toHaveLength(4);
    for (const frame of sprite.frames) {
      const grid = sprite.tilemaps[`${sprite.layers[0].id}:${frame.id}`];
      expect(grid.slice(-4)).toEqual([1, 2, 3, 1]);
    }
    expect(tools).toContain("edit_tilesets");
  }
});

test("starting over allows the ground to be laid again", async () => {
  const { sprite } = await play(["ground", "reset", "ground"]);
  expect(sprite.tilesets).toHaveLength(1);
});

test("asking twice for the ground changes nothing", async () => {
  const { sprite, texts } = await play(["ground", "ground"]);
  expect(sprite.tilesets).toHaveLength(1);
  expect(texts.at(-1)).toContain("already");
});

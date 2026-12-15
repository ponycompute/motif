import { expect, test } from "bun:test";
import {
  agentCommand,
  CLAUDE_ADAPTER,
  CODEX_ADAPTER,
  HIDE_CLAUDE_AUTH,
} from "./agent-commands";

test("Antigravity speaks ACP itself", () => {
  const { command, args } = agentCommand("antigravity", {
    claudeSubscription: false,
  });
  expect([command, ...args]).toEqual(["agy", "acp"]);
});

test("Claude refuses subscription sign-in unless the user allowed it", () => {
  expect(agentCommand("claude", { claudeSubscription: false }).args).toEqual([
    "-y",
    CLAUDE_ADAPTER,
    HIDE_CLAUDE_AUTH,
  ]);
  expect(agentCommand("claude", { claudeSubscription: true }).args).toEqual([
    "-y",
    CLAUDE_ADAPTER,
  ]);
});

test("Codex runs through its pinned adapter", () => {
  expect(agentCommand("codex", { claudeSubscription: true }).args).toEqual([
    "-y",
    CODEX_ADAPTER,
  ]);
});
